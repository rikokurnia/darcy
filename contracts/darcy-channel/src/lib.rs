#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, Bytes, BytesN, Env,
    IntoVal, Symbol, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ChannelError {
    InvalidSignature = 1,
    UnderpaidVoucher = 2,
    NonceReplay = 3,
    ExceedsDeposit = 4,
    ChannelExpired = 5,
    NotExpiredYet = 6,
    ChannelAlreadySettled = 7,
    ChannelNotFound = 8,
    InvalidAmount = 9,
    AlreadyInitialized = 10,
    NotInitialized = 11,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum ChannelStatus {
    Open = 0,
    Settled = 1,
    Reclaimed = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Channel {
    pub channel_id: BytesN<32>,
    pub funder: Address,
    pub recipient: Address,
    pub pubkey_ed25519: BytesN<32>,
    pub deposit: i128,
    pub last_spent: i128,
    pub last_nonce: u64,
    pub deadline: u64,
    pub funded_from_vault: bool,
    pub status: ChannelStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    UsdcToken,
    VaultContract,
    NonceSeq,
    Channel(BytesN<32>),
}

#[contract]
pub struct DarcyChannel;

impl DarcyChannel {
    fn token(env: &Env) -> Result<token::Client<'_>, ChannelError> {
        let addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::UsdcToken)
            .ok_or(ChannelError::NotInitialized)?;
        Ok(token::Client::new(env, &addr))
    }

    fn build_payload(
        env: &Env,
        channel_id: &BytesN<32>,
        cumulative_spent: i128,
        nonce: u64,
        timestamp: u64,
    ) -> Bytes {
        let mut msg = Bytes::new(env);
        msg.extend_from_slice(b"DARCY_MPP_V1");
        msg.extend_from_slice(&channel_id.to_array());
        msg.extend_from_slice(&cumulative_spent.to_be_bytes());
        msg.extend_from_slice(&nonce.to_be_bytes());
        msg.extend_from_slice(&timestamp.to_be_bytes());
        msg
    }

    fn verify_voucher(
        env: &Env,
        ch: &Channel,
        cumulative_spent: i128,
        nonce: u64,
        timestamp: u64,
        signature: &BytesN<64>,
    ) -> Result<(), ChannelError> {
        if ch.status != ChannelStatus::Open {
            return Err(ChannelError::ChannelAlreadySettled);
        }
        if env.ledger().timestamp() > ch.deadline || timestamp > ch.deadline {
            return Err(ChannelError::ChannelExpired);
        }
        if nonce <= ch.last_nonce {
            return Err(ChannelError::NonceReplay);
        }
        if cumulative_spent < ch.last_spent || cumulative_spent < 0 {
            return Err(ChannelError::UnderpaidVoucher);
        }
        if cumulative_spent > ch.deposit {
            return Err(ChannelError::ExceedsDeposit);
        }
        if signature.to_array() == [0u8; 64] {
            return Err(ChannelError::InvalidSignature);
        }

        let msg = Self::build_payload(env, &ch.channel_id, cumulative_spent, nonce, timestamp);
        env.crypto()
            .ed25519_verify(&ch.pubkey_ed25519, &msg, signature);
        Ok(())
    }

    fn refund_to_funder_or_vault(env: &Env, ch: &Channel, refund: i128) -> Result<(), ChannelError> {
        if refund <= 0 {
            return Ok(());
        }
        if ch.funded_from_vault {
            if let Some(vault_addr) = env
                .storage()
                .instance()
                .get::<_, Address>(&DataKey::VaultContract)
            {
                let args: Vec<Val> = (
                    env.current_contract_address(),
                    ch.funder.clone(),
                    refund,
                )
                    .into_val(env);
                env.invoke_contract::<()>(&vault_addr, &Symbol::new(env, "return_unused"), args);
                return Ok(());
            }
        }
        let token_client = Self::token(env)?;
        token_client.transfer(&env.current_contract_address(), &ch.funder, &refund);
        Ok(())
    }
}

#[contractimpl]
impl DarcyChannel {
    pub fn initialize(
        env: Env,
        admin: Address,
        usdc_token: Address,
        vault_contract: Option<Address>,
    ) -> Result<(), ChannelError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(ChannelError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::UsdcToken, &usdc_token);
        if let Some(v) = vault_contract {
            env.storage().instance().set(&DataKey::VaultContract, &v);
        }
        env.storage().instance().set(&DataKey::NonceSeq, &0u64);
        Ok(())
    }

    /// Computes exact deterministic Ed25519 voucher payload bytes for client signing.
    pub fn voucher_payload(
        env: Env,
        channel_id: BytesN<32>,
        cumulative_spent: i128,
        nonce: u64,
        timestamp: u64,
    ) -> Bytes {
        Self::build_payload(&env, &channel_id, cumulative_spent, nonce, timestamp)
    }

    /// Opens a 4B one-way MPP streaming channel funded directly by `funder` in Circle Testnet USDC.
    pub fn open(
        env: Env,
        funder: Address,
        recipient: Address,
        pubkey_ed25519: BytesN<32>,
        deposit: i128,
        deadline: u64,
    ) -> Result<BytesN<32>, ChannelError> {
        funder.require_auth();
        if deposit <= 0 {
            return Err(ChannelError::InvalidAmount);
        }
        if deadline <= env.ledger().timestamp() {
            return Err(ChannelError::ChannelExpired);
        }

        let token_client = Self::token(&env)?;
        token_client.transfer(&funder, &env.current_contract_address(), &deposit);

        let seq: u64 = env.storage().instance().get(&DataKey::NonceSeq).unwrap_or(0) + 1;
        env.storage().instance().set(&DataKey::NonceSeq, &seq);

        let mut seed = Bytes::new(&env);
        seed.extend_from_slice(&seq.to_be_bytes());
        seed.extend_from_slice(&pubkey_ed25519.to_array());
        seed.extend_from_slice(&deadline.to_be_bytes());
        let channel_id: BytesN<32> = env.crypto().sha256(&seed).into();

        let ch = Channel {
            channel_id: channel_id.clone(),
            funder: funder.clone(),
            recipient,
            pubkey_ed25519,
            deposit,
            last_spent: 0,
            last_nonce: 0,
            deadline,
            funded_from_vault: false,
            status: ChannelStatus::Open,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Channel(channel_id.clone()), &ch);

        env.events().publish(
            (Symbol::new(&env, "channel_open"), funder, channel_id.clone()),
            (deposit, deadline),
        );
        Ok(channel_id)
    }

    /// Opens a channel whose deposit was allocated from `darcy-vault` via `allocate_to_channel`.
    pub fn open_from_vault(
        env: Env,
        channel_id: BytesN<32>,
        funder: Address,
        recipient: Address,
        pubkey_ed25519: BytesN<32>,
        deposit: i128,
        deadline: u64,
    ) -> Result<BytesN<32>, ChannelError> {
        funder.require_auth();
        if deposit <= 0 {
            return Err(ChannelError::InvalidAmount);
        }
        if deadline <= env.ledger().timestamp() {
            return Err(ChannelError::ChannelExpired);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Channel(channel_id.clone()))
        {
            return Err(ChannelError::NonceReplay);
        }

        let ch = Channel {
            channel_id: channel_id.clone(),
            funder: funder.clone(),
            recipient,
            pubkey_ed25519,
            deposit,
            last_spent: 0,
            last_nonce: 0,
            deadline,
            funded_from_vault: true,
            status: ChannelStatus::Open,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Channel(channel_id.clone()), &ch);

        env.events().publish(
            (Symbol::new(&env, "channel_open_vault"), funder, channel_id.clone()),
            (deposit, deadline),
        );
        Ok(channel_id)
    }

    /// Checkpoints a monotonic off-chain voucher on-chain without closing the channel.
    pub fn checkpoint(
        env: Env,
        channel_id: BytesN<32>,
        cumulative_spent: i128,
        nonce: u64,
        timestamp: u64,
        signature: BytesN<64>,
    ) -> Result<(), ChannelError> {
        let mut ch: Channel = env
            .storage()
            .persistent()
            .get(&DataKey::Channel(channel_id.clone()))
            .ok_or(ChannelError::ChannelNotFound)?;

        Self::verify_voucher(&env, &ch, cumulative_spent, nonce, timestamp, &signature)?;

        ch.last_spent = cumulative_spent;
        ch.last_nonce = nonce;
        env.storage()
            .persistent()
            .set(&DataKey::Channel(channel_id.clone()), &ch);

        env.events().publish(
            (Symbol::new(&env, "voucher_checkpoint"), channel_id),
            (cumulative_spent, nonce),
        );
        Ok(())
    }

    /// Single-settlement close: verifies final cumulative Ed25519 voucher, pays operator
    /// `cumulative_spent`, and records `deposit - cumulative_spent` as claimable user refund.
    pub fn settle(
        env: Env,
        channel_id: BytesN<32>,
        cumulative_spent: i128,
        nonce: u64,
        timestamp: u64,
        signature: BytesN<64>,
    ) -> Result<(i128, i128), ChannelError> {
        let mut ch: Channel = env
            .storage()
            .persistent()
            .get(&DataKey::Channel(channel_id.clone()))
            .ok_or(ChannelError::ChannelNotFound)?;

        Self::verify_voucher(&env, &ch, cumulative_spent, nonce, timestamp, &signature)?;

        ch.last_spent = cumulative_spent;
        ch.last_nonce = nonce;
        ch.status = ChannelStatus::Settled;
        env.storage()
            .persistent()
            .set(&DataKey::Channel(channel_id.clone()), &ch);

        let token_client = Self::token(&env)?;
        if cumulative_spent > 0 {
            token_client.transfer(
                &env.current_contract_address(),
                &ch.recipient,
                &cumulative_spent,
            );
        }

        let refund = ch.deposit - cumulative_spent;
        Self::refund_to_funder_or_vault(&env, &ch, refund)?;

        env.events().publish(
            (Symbol::new(&env, "channel_settled"), channel_id),
            (cumulative_spent, refund, nonce),
        );
        Ok((cumulative_spent, refund))
    }

    /// Reclaims remaining deposit after `deadline` if provider never settled.
    /// Pays any previously checkpointed `last_spent` to recipient, returns remainder to funder.
    pub fn reclaim_expired(env: Env, channel_id: BytesN<32>) -> Result<i128, ChannelError> {
        let mut ch: Channel = env
            .storage()
            .persistent()
            .get(&DataKey::Channel(channel_id.clone()))
            .ok_or(ChannelError::ChannelNotFound)?;

        if ch.status != ChannelStatus::Open {
            return Err(ChannelError::ChannelAlreadySettled);
        }
        if env.ledger().timestamp() <= ch.deadline {
            return Err(ChannelError::NotExpiredYet);
        }

        ch.status = ChannelStatus::Reclaimed;
        env.storage()
            .persistent()
            .set(&DataKey::Channel(channel_id.clone()), &ch);

        let token_client = Self::token(&env)?;
        if ch.last_spent > 0 {
            token_client.transfer(&env.current_contract_address(), &ch.recipient, &ch.last_spent);
        }
        let refund = ch.deposit - ch.last_spent;
        Self::refund_to_funder_or_vault(&env, &ch, refund)?;

        env.events().publish(
            (Symbol::new(&env, "channel_reclaimed"), channel_id),
            (ch.last_spent, refund),
        );
        Ok(refund)
    }

    pub fn get_channel(env: Env, channel_id: BytesN<32>) -> Result<Channel, ChannelError> {
        env.storage()
            .persistent()
            .get(&DataKey::Channel(channel_id))
            .ok_or(ChannelError::ChannelNotFound)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    fn sign_voucher(
        env: &Env,
        sk: &SigningKey,
        channel_id: &BytesN<32>,
        cumulative_spent: &i128,
        nonce: u64,
        timestamp: u64,
    ) -> BytesN<64> {
        let mut raw = [0u8; 76];
        raw[0..12].copy_from_slice(b"DARCY_MPP_V1");
        raw[12..44].copy_from_slice(&channel_id.to_array());
        raw[44..60].copy_from_slice(&(*cumulative_spent).to_be_bytes());
        raw[60..68].copy_from_slice(&nonce.to_be_bytes());
        raw[68..76].copy_from_slice(&timestamp.to_be_bytes());
        let sig = sk.sign(&raw);
        BytesN::from_array(env, &sig.to_bytes())
    }

    fn setup_channel() -> (
        Env,
        DarcyChannelClient<'static>,
        TokenClient<'static>,
        Address,
        Address,
        SigningKey,
        BytesN<32>,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 1_000);

        let admin = Address::generate(&env);
        let funder = Address::generate(&env);
        let recipient = Address::generate(&env);

        let token_admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(token_admin);
        let token_addr = token_contract.address();
        let sac = StellarAssetClient::new(&env, &token_addr);
        let tok = TokenClient::new(&env, &token_addr);
        sac.mint(&funder, &100_0000000);

        let ch_contract = env.register(DarcyChannel, ());
        let client = DarcyChannelClient::new(&env, &ch_contract);
        client.initialize(&admin, &token_addr, &None);

        let sk = SigningKey::from_bytes(&[42u8; 32]);
        let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());
        (env, client, tok, funder, recipient, sk, pk)
    }

    #[test]
    fn test_open_and_single_settlement_happy_path() {
        let (env, client, tok, funder, recipient, sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let sig = sign_voucher(&env, &sk, &ch_id, &2_5000000, 1, 1_200);
        let (paid, refund) = client.settle(&ch_id, &2_5000000, &1, &1_200, &sig);

        assert_eq!(paid, 2_5000000);
        assert_eq!(refund, 7_5000000);
        assert_eq!(tok.balance(&recipient), 2_5000000);
        assert_eq!(tok.balance(&funder), 97_5000000);

        // Double settle MUST be rejected
        let sig2 = sign_voucher(&env, &sk, &ch_id, &2_5000000, 2, 1_300);
        assert_eq!(
            client.try_settle(&ch_id, &2_5000000, &2, &1_300, &sig2),
            Err(Ok(ChannelError::ChannelAlreadySettled))
        );
    }

    #[test]
    fn test_scenario_2_nonce_replay_and_backwards_nonce_rejected() {
        let (env, client, _tok, funder, recipient, sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let sig1 = sign_voucher(&env, &sk, &ch_id, &1_0000000, 3, 1_100);
        client.checkpoint(&ch_id, &1_0000000, &3, &1_100, &sig1);

        // Replay exact nonce 3 -> NonceReplay (#3)
        assert_eq!(
            client.try_checkpoint(&ch_id, &1_5000000, &3, &1_150, &sig1),
            Err(Ok(ChannelError::NonceReplay))
        );

        // Older nonce 2 -> NonceReplay (#3)
        let sig_old = sign_voucher(&env, &sk, &ch_id, &1_5000000, 2, 1_150);
        assert_eq!(
            client.try_settle(&ch_id, &1_5000000, &2, &1_150, &sig_old),
            Err(Ok(ChannelError::NonceReplay))
        );
    }

    #[test]
    fn test_scenario_1_underpaid_voucher_rejected() {
        let (env, client, _tok, funder, recipient, sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let sig1 = sign_voucher(&env, &sk, &ch_id, &2_0000000, 1, 1_100);
        client.checkpoint(&ch_id, &2_0000000, &1, &1_100, &sig1);

        // 1 stroop less than last_spent -> UnderpaidVoucher (#2)
        let sig_under = sign_voucher(&env, &sk, &ch_id, &1_9999999, 2, 1_200);
        assert_eq!(
            client.try_settle(&ch_id, &1_9999999, &2, &1_200, &sig_under),
            Err(Ok(ChannelError::UnderpaidVoucher))
        );
    }

    #[test]
    fn test_exceeds_deposit_rejected() {
        let (env, client, _tok, funder, recipient, sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let sig = sign_voucher(&env, &sk, &ch_id, &10_0000001, 1, 1_100);
        assert_eq!(
            client.try_settle(&ch_id, &10_0000001, &1, &1_100, &sig),
            Err(Ok(ChannelError::ExceedsDeposit))
        );
    }

    #[test]
    fn test_zero_signature_rejected() {
        let (env, client, _tok, funder, recipient, _sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let bad_sig = BytesN::from_array(&env, &[0u8; 64]);
        assert_eq!(
            client.try_settle(&ch_id, &1_0000000, &1, &1_100, &bad_sig),
            Err(Ok(ChannelError::InvalidSignature))
        );
    }

    #[test]
    #[should_panic]
    fn test_forged_ed25519_signature_traps_on_chain() {
        let (env, client, _tok, funder, recipient, _sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        let wrong_sk = SigningKey::from_bytes(&[99u8; 32]);
        let forged = sign_voucher(&env, &wrong_sk, &ch_id, &1_0000000, 1, 1_100);
        client.settle(&ch_id, &1_0000000, &1, &1_100, &forged);
    }

    #[test]
    fn test_scenario_3_reclaim_expired_when_provider_never_settles() {
        let (env, client, tok, funder, recipient, sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);

        // Reclaim before deadline -> NotExpiredYet (#6)
        assert_eq!(
            client.try_reclaim_expired(&ch_id),
            Err(Ok(ChannelError::NotExpiredYet))
        );

        // Provider checkpoints 1 USDC then disappears
        let sig = sign_voucher(&env, &sk, &ch_id, &1_0000000, 1, 2_000);
        client.checkpoint(&ch_id, &1_0000000, &1, &2_000, &sig);

        // Advance ledger past deadline
        env.ledger().with_mut(|l| l.timestamp = 5_001);

        // Late settle rejected -> ChannelExpired (#5)
        let sig2 = sign_voucher(&env, &sk, &ch_id, &2_0000000, 2, 5_001);
        assert_eq!(
            client.try_settle(&ch_id, &2_0000000, &2, &5_001, &sig2),
            Err(Ok(ChannelError::ChannelExpired))
        );

        // Funder reclaims remaining 9 USDC; provider gets checkpointed 1 USDC
        let refund = client.reclaim_expired(&ch_id);
        assert_eq!(refund, 9_0000000);
        assert_eq!(tok.balance(&funder), 99_0000000);
        assert_eq!(tok.balance(&recipient), 1_0000000);
    }

    #[test]
    fn test_voucher_payload_matches_signing_format() {
        let (_env, client, _tok, funder, recipient, _sk, pk) = setup_channel();
        let ch_id = client.open(&funder, &recipient, &pk, &10_0000000, &5_000);
        let payload = client.voucher_payload(&ch_id, &12345, &7, &2000);
        assert_eq!(payload.len(), 76);
    }

    #[test]
    fn test_scenario_10_settlement_never_exceeds_approved_deposit_cap() {
        let (env, client, tok, funder, recipient, sk, pk) = setup_channel();
        // Approved session cap = 1.00 USDC
        let ch_id = client.open(&funder, &recipient, &pk, &1_0000000, &5_000);
        // Any attempt to charge above 1.00 USDC is rejected on-chain
        let sig_over = sign_voucher(&env, &sk, &ch_id, &1_0500000, 1, 1_100);
        assert_eq!(
            client.try_settle(&ch_id, &1_0500000, &1, &1_100, &sig_over),
            Err(Ok(ChannelError::ExceedsDeposit))
        );
        // Capped settlement at exact approved cap succeeds
        let sig_cap = sign_voucher(&env, &sk, &ch_id, &1_0000000, 2, 1_200);
        let (paid, refund) = client.settle(&ch_id, &1_0000000, &2, &1_200, &sig_cap);
        assert_eq!(paid, 1_0000000);
        assert_eq!(refund, 0);
        assert_eq!(tok.balance(&recipient), 1_0000000);
    }

    #[test]
    fn test_zero_deposit_or_expired_open_rejected() {
        let (_env, client, _tok, funder, recipient, _sk, pk) = setup_channel();
        assert_eq!(
            client.try_open(&funder, &recipient, &pk, &0, &5_000),
            Err(Ok(ChannelError::InvalidAmount))
        );
        assert_eq!(
            client.try_open(&funder, &recipient, &pk, &1_0000000, &999),
            Err(Ok(ChannelError::ChannelExpired))
        );
    }
}
