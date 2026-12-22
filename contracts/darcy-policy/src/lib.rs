#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, Bytes, BytesN, Env,
    Symbol,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PolicyError {
    PolicyPaused = 10,
    DailyCapExceeded = 11,
    PerTxCapExceeded = 12,
    UnapprovedDestination = 13,
    BridgeFeeTooHigh = 14,
    ReserveBreached = 15,
    Unauthorized = 16,
    RouteNotFound = 17,
    InvalidState = 18,
    InvalidAmount = 19,
    AlreadyInitialized = 20,
    NotInitialized = 21,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Rail {
    Cctp = 0,
    AxelarGmp = 1,
    LayerZeroV2 = 2,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum RouteStatus {
    InFlight = 0,
    Reported = 1,
    Confirmed = 2,
    Cancelled = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyConfig {
    pub owner: Address,
    pub agent: Address,
    pub usdc_token: Address,
    pub daily_cap: i128,
    pub per_tx_cap: i128,
    pub max_fee_bps: u32,
    pub min_reserve_usdc: i128,
    pub paused: bool,
    pub spent_24h: i128,
    pub in_flight_total: i128,
    pub window_start: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RouteRecord {
    pub route_id: BytesN<32>,
    pub rail: Rail,
    pub dest_chain: u32,
    pub dest_addr: Bytes,
    pub amount: i128,
    pub est_fee: i128,
    pub deadline: u64,
    pub status: RouteStatus,
    pub dest_tx_hash: Bytes,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    RouteSeq,
    ApprovedDest(u32, Bytes),
    Route(BytesN<32>),
}

const WINDOW_SECONDS: u64 = 86_400;

#[contract]
pub struct DarcyPolicy;

impl DarcyPolicy {
    fn get_config(env: &Env) -> Result<PolicyConfig, PolicyError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(PolicyError::NotInitialized)
    }

    fn set_config(env: &Env, cfg: &PolicyConfig) {
        env.storage().instance().set(&DataKey::Config, cfg);
    }

    fn roll_window(env: &Env, cfg: &mut PolicyConfig) {
        let now = env.ledger().timestamp();
        if now >= cfg.window_start + WINDOW_SECONDS {
            cfg.spent_24h = 0;
            cfg.window_start = now;
        }
    }
}

#[contractimpl]
impl DarcyPolicy {
    pub fn initialize(
        env: Env,
        owner: Address,
        agent: Address,
        usdc_token: Address,
        daily_cap: i128,
        per_tx_cap: i128,
        max_fee_bps: u32,
        min_reserve_usdc: i128,
    ) -> Result<(), PolicyError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(PolicyError::AlreadyInitialized);
        }
        let cfg = PolicyConfig {
            owner,
            agent,
            usdc_token,
            daily_cap,
            per_tx_cap,
            max_fee_bps,
            min_reserve_usdc,
            paused: false,
            spent_24h: 0,
            in_flight_total: 0,
            window_start: env.ledger().timestamp(),
        };
        Self::set_config(&env, &cfg);
        env.storage().instance().set(&DataKey::RouteSeq, &0u64);
        Ok(())
    }

    pub fn set_policy(
        env: Env,
        owner: Address,
        daily_cap: i128,
        per_tx_cap: i128,
        max_fee_bps: u32,
        min_reserve_usdc: i128,
    ) -> Result<(), PolicyError> {
        owner.require_auth();
        let mut cfg = Self::get_config(&env)?;
        if owner != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        cfg.daily_cap = daily_cap;
        cfg.per_tx_cap = per_tx_cap;
        cfg.max_fee_bps = max_fee_bps;
        cfg.min_reserve_usdc = min_reserve_usdc;
        Self::set_config(&env, &cfg);
        Ok(())
    }

    pub fn set_approved_destination(
        env: Env,
        owner: Address,
        dest_chain: u32,
        dest_addr: Bytes,
        approved: bool,
    ) -> Result<(), PolicyError> {
        owner.require_auth();
        let cfg = Self::get_config(&env)?;
        if owner != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        env.storage()
            .persistent()
            .set(&DataKey::ApprovedDest(dest_chain, dest_addr), &approved);
        Ok(())
    }

    pub fn pause(env: Env, owner: Address, paused: bool) -> Result<(), PolicyError> {
        owner.require_auth();
        let mut cfg = Self::get_config(&env)?;
        if owner != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        cfg.paused = paused;
        Self::set_config(&env, &cfg);
        Ok(())
    }

    pub fn deposit_operator_funds(
        env: Env,
        owner: Address,
        amount: i128,
    ) -> Result<(), PolicyError> {
        owner.require_auth();
        let cfg = Self::get_config(&env)?;
        if owner != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        if amount <= 0 {
            return Err(PolicyError::InvalidAmount);
        }
        let tok = token::Client::new(&env, &cfg.usdc_token);
        tok.transfer(&owner, &env.current_contract_address(), &amount);
        Ok(())
    }

    pub fn withdraw_operator_funds(
        env: Env,
        owner: Address,
        amount: i128,
    ) -> Result<(), PolicyError> {
        owner.require_auth();
        let cfg = Self::get_config(&env)?;
        if owner != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        if amount <= 0 {
            return Err(PolicyError::InvalidAmount);
        }
        let tok = token::Client::new(&env, &cfg.usdc_token);
        tok.transfer(&env.current_contract_address(), &owner, &amount);
        Ok(())
    }

    /// Single-use authorization for 4C cross-chain treasury rebalance.
    /// Enforces Pause, PerTxCap, DailyCap (including in-flight), ApprovedDestination,
    /// MaxFeeBps, and MinReserveUsdc BEFORE moving a single stroop of operator cash.
    pub fn authorize_rebalance(
        env: Env,
        agent: Address,
        rail: Rail,
        dest_chain: u32,
        dest_addr: Bytes,
        amount: i128,
        est_fee: i128,
        deadline: u64,
    ) -> Result<BytesN<32>, PolicyError> {
        agent.require_auth();
        let mut cfg = Self::get_config(&env)?;
        if agent != cfg.agent {
            return Err(PolicyError::Unauthorized);
        }
        if cfg.paused {
            return Err(PolicyError::PolicyPaused);
        }
        if amount <= 0 || est_fee < 0 || deadline <= env.ledger().timestamp() {
            return Err(PolicyError::InvalidAmount);
        }

        Self::roll_window(&env, &mut cfg);

        if amount > cfg.per_tx_cap {
            return Err(PolicyError::PerTxCapExceeded);
        }
        if cfg.spent_24h + cfg.in_flight_total + amount > cfg.daily_cap {
            return Err(PolicyError::DailyCapExceeded);
        }

        let is_approved: bool = env
            .storage()
            .persistent()
            .get(&DataKey::ApprovedDest(dest_chain, dest_addr.clone()))
            .unwrap_or(false);
        if !is_approved {
            return Err(PolicyError::UnapprovedDestination);
        }

        // est_fee / amount <= max_fee_bps / 10_000
        let lhs = est_fee
            .checked_mul(10_000)
            .ok_or(PolicyError::BridgeFeeTooHigh)?;
        let rhs = amount
            .checked_mul(cfg.max_fee_bps as i128)
            .ok_or(PolicyError::BridgeFeeTooHigh)?;
        if lhs > rhs {
            return Err(PolicyError::BridgeFeeTooHigh);
        }

        let tok = token::Client::new(&env, &cfg.usdc_token);
        let current_balance = tok.balance(&env.current_contract_address());
        if current_balance - amount < cfg.min_reserve_usdc {
            return Err(PolicyError::ReserveBreached);
        }

        let seq: u64 = env.storage().instance().get(&DataKey::RouteSeq).unwrap_or(0) + 1;
        env.storage().instance().set(&DataKey::RouteSeq, &seq);

        let mut seed = Bytes::new(&env);
        seed.extend_from_slice(&seq.to_be_bytes());
        seed.extend_from_slice(&dest_chain.to_be_bytes());
        seed.extend_from_slice(&amount.to_be_bytes());
        seed.extend_from_slice(&deadline.to_be_bytes());
        let route_id: BytesN<32> = env.crypto().sha256(&seed).into();

        cfg.in_flight_total += amount;
        Self::set_config(&env, &cfg);

        let record = RouteRecord {
            route_id: route_id.clone(),
            rail,
            dest_chain,
            dest_addr: dest_addr.clone(),
            amount,
            est_fee,
            deadline,
            status: RouteStatus::InFlight,
            dest_tx_hash: Bytes::new(&env),
        };
        env.storage()
            .persistent()
            .set(&DataKey::Route(route_id.clone()), &record);

        // Release authorized USDC to agent for CCTP/Axelar/LZ bridge execution
        tok.transfer(&env.current_contract_address(), &agent, &amount);

        env.events().publish(
            (Symbol::new(&env, "rebalance_authorized"), route_id.clone()),
            (rail, dest_chain, amount, est_fee),
        );
        Ok(route_id)
    }

    /// Records destination hash as `Reported`; upgrades to `Confirmed` only when `verified == true`
    /// after destination chain proof has been checked.
    pub fn mark_settled(
        env: Env,
        caller: Address,
        route_id: BytesN<32>,
        dest_tx_hash: Bytes,
        verified: bool,
    ) -> Result<RouteStatus, PolicyError> {
        caller.require_auth();
        let mut cfg = Self::get_config(&env)?;
        if caller != cfg.agent && caller != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }

        let mut rec: RouteRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Route(route_id.clone()))
            .ok_or(PolicyError::RouteNotFound)?;

        if rec.status == RouteStatus::Cancelled || rec.status == RouteStatus::Confirmed {
            return Err(PolicyError::InvalidState);
        }

        if rec.status == RouteStatus::InFlight {
            Self::roll_window(&env, &mut cfg);
            cfg.in_flight_total -= rec.amount;
            cfg.spent_24h += rec.amount;
            Self::set_config(&env, &cfg);
        }

        rec.dest_tx_hash = dest_tx_hash;
        if verified {
            // Only owner or confirmed verifier can promote to Confirmed
            if caller != cfg.owner {
                return Err(PolicyError::Unauthorized);
            }
            rec.status = RouteStatus::Confirmed;
        } else {
            rec.status = RouteStatus::Reported;
        }

        env.storage()
            .persistent()
            .set(&DataKey::Route(route_id.clone()), &rec);

        env.events().publish(
            (Symbol::new(&env, "rebalance_status"), route_id),
            rec.status,
        );
        Ok(rec.status)
    }

    /// Cancels an unexecuted in-flight route by returning USDC to the policy contract.
    pub fn cancel_route(
        env: Env,
        agent: Address,
        route_id: BytesN<32>,
    ) -> Result<(), PolicyError> {
        agent.require_auth();
        let mut cfg = Self::get_config(&env)?;
        if agent != cfg.agent && agent != cfg.owner {
            return Err(PolicyError::Unauthorized);
        }
        let mut rec: RouteRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Route(route_id.clone()))
            .ok_or(PolicyError::RouteNotFound)?;
        if rec.status != RouteStatus::InFlight {
            return Err(PolicyError::InvalidState);
        }

        let tok = token::Client::new(&env, &cfg.usdc_token);
        tok.transfer(&agent, &env.current_contract_address(), &rec.amount);

        cfg.in_flight_total -= rec.amount;
        Self::set_config(&env, &cfg);

        rec.status = RouteStatus::Cancelled;
        env.storage()
            .persistent()
            .set(&DataKey::Route(route_id), &rec);
        Ok(())
    }

    pub fn get_policy(env: Env) -> Result<PolicyConfig, PolicyError> {
        Self::get_config(&env)
    }

    pub fn get_route(env: Env, route_id: BytesN<32>) -> Result<RouteRecord, PolicyError> {
        env.storage()
            .persistent()
            .get(&DataKey::Route(route_id))
            .ok_or(PolicyError::RouteNotFound)
    }

    pub fn is_destination_approved(env: Env, dest_chain: u32, dest_addr: Bytes) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::ApprovedDest(dest_chain, dest_addr))
            .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    fn setup_policy() -> (
        Env,
        DarcyPolicyClient<'static>,
        TokenClient<'static>,
        Address,
        Address,
        Bytes,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 10_000);

        let owner = Address::generate(&env);
        let agent = Address::generate(&env);
        let token_admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(token_admin);
        let token_addr = token_contract.address();
        let sac = StellarAssetClient::new(&env, &token_addr);
        let tok = TokenClient::new(&env, &token_addr);
        sac.mint(&owner, &10_000_0000000);

        let policy_id = env.register(DarcyPolicy, ());
        let client = DarcyPolicyClient::new(&env, &policy_id);
        // Daily cap: 5,000 USDC | Per-tx: 1,000 USDC | Max fee: 50 bps (0.50%) | Min reserve: 2,000 USDC
        client.initialize(
            &owner,
            &agent,
            &token_addr,
            &5_000_0000000,
            &1_000_0000000,
            &50,
            &2_000_0000000,
        );
        client.deposit_operator_funds(&owner, &8_000_0000000);

        let dest = Bytes::from_slice(&env, b"0x58377A7e942E75bB1284B51b48D84601f95304A4");
        client.set_approved_destination(&owner, &6, &dest, &true);

        (env, client, tok, owner, agent, dest)
    }

    #[test]
    fn test_authorize_rebalance_and_two_stage_settlement() {
        let (env, client, tok, owner, agent, dest) = setup_policy();
        let route_id = client.authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &dest,
            &500_0000000,
            &2_0000000, // 0.40% <= 0.50%
            &20_000,
        );
        assert_eq!(tok.balance(&agent), 500_0000000);
        assert_eq!(client.get_policy().in_flight_total, 500_0000000);

        // Agent reports dest tx hash -> Reported
        let tx_hash = Bytes::from_slice(&env, b"0xabc123");
        let st1 = client.mark_settled(&agent, &route_id, &tx_hash, &false);
        assert_eq!(st1, RouteStatus::Reported);
        assert_eq!(client.get_policy().in_flight_total, 0);
        assert_eq!(client.get_policy().spent_24h, 500_0000000);

        // Agent cannot self-confirm; only owner promotes to Confirmed
        assert_eq!(
            client.try_mark_settled(&agent, &route_id, &tx_hash, &true),
            Err(Ok(PolicyError::Unauthorized))
        );
        let st2 = client.mark_settled(&owner, &route_id, &tx_hash, &true);
        assert_eq!(st2, RouteStatus::Confirmed);
    }

    #[test]
    fn test_scenario_4_daily_cap_exceeded_refused_on_chain() {
        let (_env, client, tok, owner, agent, dest) = setup_policy();
        client.set_policy(&owner, &1_500_0000000, &1_000_0000000, &50, &2_000_0000000);

        // First 900 USDC in-flight
        client.authorize_rebalance(&agent, &Rail::Cctp, &6, &dest, &900_0000000, &1_0000000, &20_000);
        // Second 700 USDC would reach 1,600 > 1,500 daily cap -> DailyCapExceeded (#11)
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &dest,
            &700_0000000,
            &1_0000000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::DailyCapExceeded)));
        assert_eq!(tok.balance(&agent), 900_0000000);
    }

    #[test]
    fn test_per_tx_cap_exceeded_refused() {
        let (_env, client, _tok, _owner, agent, dest) = setup_policy();
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &dest,
            &1_000_0000001,
            &1_0000000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::PerTxCapExceeded)));
    }

    #[test]
    fn test_scenario_5_unapproved_destination_refused() {
        let (env, client, _tok, _owner, agent, _dest) = setup_policy();
        let rogue = Bytes::from_slice(&env, b"0xdeadbeef00000000000000000000000000000000");
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &rogue,
            &100_0000000,
            &1000000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::UnapprovedDestination)));
    }

    #[test]
    fn test_scenario_6_bridge_fee_too_high_refused() {
        let (_env, client, _tok, _owner, agent, dest) = setup_policy();
        // 500 USDC * 0.50% = 2.50 USDC max fee; 3.00 USDC fee -> BridgeFeeTooHigh (#14)
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &dest,
            &500_0000000,
            &3_0000000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::BridgeFeeTooHigh)));
    }

    #[test]
    fn test_min_reserve_breached_refused() {
        let (_env, client, _tok, owner, agent, dest) = setup_policy();
        // Withdraw 5,800 so balance is 2,200 USDC (min reserve = 2,000)
        client.withdraw_operator_funds(&owner, &5_800_0000000);
        // Attempt to send 300 -> would leave 1,900 < 2,000 -> ReserveBreached (#15)
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::AxelarGmp,
            &6,
            &dest,
            &300_0000000,
            &500000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::ReserveBreached)));
    }

    #[test]
    fn test_paused_policy_refuses_all_rebalances() {
        let (_env, client, _tok, owner, agent, dest) = setup_policy();
        client.pause(&owner, &true);
        let res = client.try_authorize_rebalance(
            &agent,
            &Rail::Cctp,
            &6,
            &dest,
            &100_0000000,
            &100000,
            &20_000,
        );
        assert_eq!(res, Err(Ok(PolicyError::PolicyPaused)));
    }

    #[test]
    fn test_daily_window_resets_after_24h() {
        let (env, client, _tok, owner, agent, dest) = setup_policy();
        client.set_policy(&owner, &1_000_0000000, &1_000_0000000, &50, &2_000_0000000);
        let r1 = client.authorize_rebalance(&agent, &Rail::Cctp, &6, &dest, &900_0000000, &1_0000000, &20_000);
        client.mark_settled(&agent, &r1, &Bytes::from_slice(&env, b"0x1"), &false);

        // Next day -> window resets
        env.ledger().with_mut(|l| l.timestamp = 10_000 + 86_401);
        let r2 = client.authorize_rebalance(&agent, &Rail::Cctp, &6, &dest, &900_0000000, &1_0000000, &120_000);
        assert_eq!(client.get_route(&r2).status, RouteStatus::InFlight);
    }

    #[test]
    fn test_cancel_route_restores_in_flight_budget() {
        let (_env, client, _tok, _owner, agent, dest) = setup_policy();
        let r1 = client.authorize_rebalance(&agent, &Rail::LayerZeroV2, &6, &dest, &500_0000000, &1_0000000, &20_000);
        assert_eq!(client.get_policy().in_flight_total, 500_0000000);
        client.cancel_route(&agent, &r1);
        assert_eq!(client.get_policy().in_flight_total, 0);
        assert_eq!(client.get_route(&r1).status, RouteStatus::Cancelled);
    }
}
