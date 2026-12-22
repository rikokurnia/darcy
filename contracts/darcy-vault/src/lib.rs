#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env, Symbol,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    InvalidAmount = 4,
    InsufficientBalance = 5,
    InsufficientYield = 6,
    InsufficientLiquidity = 7,
    RedepositUnavailable = 8,
    PoolIsolationViolation = 9,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum PoolKind {
    User = 0,
    Operator = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolState {
    pub total_principal: i128,
    pub total_shares: i128,
    pub total_yield_accrued: i128,
    pub total_yield_available: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UserPosition {
    pub principal: i128,
    pub shares: i128,
    pub yield_used: i128,
    pub claimable_refund: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Operator,
    UsdcToken,
    ChannelContract,
    ApyBps,
    LiquidityCap,
    RedepositEnabled,
    Pool(PoolKind),
    UserPos(Address),
}

const SCALE: i128 = 10_000_000;

#[contract]
pub struct DarcyVault;

impl DarcyVault {
    fn get_pool(env: &Env, kind: PoolKind) -> PoolState {
        env.storage()
            .persistent()
            .get(&DataKey::Pool(kind))
            .unwrap_or(PoolState {
                total_principal: 0,
                total_shares: 0,
                total_yield_accrued: 0,
                total_yield_available: 0,
            })
    }

    fn set_pool(env: &Env, kind: PoolKind, state: &PoolState) {
        env.storage().persistent().set(&DataKey::Pool(kind), state);
    }

    fn get_user_pos(env: &Env, user: &Address) -> UserPosition {
        env.storage()
            .persistent()
            .get(&DataKey::UserPos(user.clone()))
            .unwrap_or(UserPosition {
                principal: 0,
                shares: 0,
                yield_used: 0,
                claimable_refund: 0,
            })
    }

    fn set_user_pos(env: &Env, user: &Address, pos: &UserPosition) {
        env.storage()
            .persistent()
            .set(&DataKey::UserPos(user.clone()), pos);
    }

    fn token(env: &Env) -> Result<token::Client<'_>, VaultError> {
        let addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::UsdcToken)
            .ok_or(VaultError::NotInitialized)?;
        Ok(token::Client::new(env, &addr))
    }

    fn pool_total_assets(pool: &PoolState) -> i128 {
        pool.total_principal + pool.total_yield_available
    }

    fn user_accrued_yield(pool: &PoolState, pos: &UserPosition) -> i128 {
        if pool.total_shares == 0 || pos.shares == 0 {
            return 0;
        }
        let total_value = Self::pool_total_assets(pool)
            .checked_mul(pos.shares)
            .unwrap_or(0)
            / pool.total_shares;
        if total_value > pos.principal {
            total_value - pos.principal
        } else {
            0
        }
    }

    fn check_liquidity(env: &Env, amount: i128) -> Result<(), VaultError> {
        if let Some(cap) = env.storage().instance().get::<_, i128>(&DataKey::LiquidityCap) {
            if amount > cap {
                return Err(VaultError::InsufficientLiquidity);
            }
        }
        Ok(())
    }
}

#[contractimpl]
impl DarcyVault {
    pub fn initialize(
        env: Env,
        admin: Address,
        operator: Address,
        usdc_token: Address,
        channel_contract: Address,
        initial_apy_bps: u32,
    ) -> Result<(), VaultError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(VaultError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Operator, &operator);
        env.storage().instance().set(&DataKey::UsdcToken, &usdc_token);
        env.storage()
            .instance()
            .set(&DataKey::ChannelContract, &channel_contract);
        env.storage().instance().set(&DataKey::ApyBps, &initial_apy_bps);
        env.storage().instance().set(&DataKey::RedepositEnabled, &true);
        Ok(())
    }

    pub fn set_channel_contract(
        env: Env,
        admin: Address,
        channel_contract: Address,
    ) -> Result<(), VaultError> {
        admin.require_auth();
        let stored: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(VaultError::NotInitialized)?;
        if admin != stored {
            return Err(VaultError::Unauthorized);
        }
        env.storage()
            .instance()
            .set(&DataKey::ChannelContract, &channel_contract);
        Ok(())
    }

    pub fn set_apy_bps(env: Env, admin: Address, apy_bps: u32) -> Result<(), VaultError> {
        admin.require_auth();
        let stored: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(VaultError::NotInitialized)?;
        if admin != stored {
            return Err(VaultError::Unauthorized);
        }
        env.storage().instance().set(&DataKey::ApyBps, &apy_bps);
        Ok(())
    }

    /// Sets an optional liquidity cap (used for pre-check protection when underlying Blend pool is near 100% utilization).
    pub fn set_liquidity_cap(
        env: Env,
        admin: Address,
        cap: Option<i128>,
    ) -> Result<(), VaultError> {
        admin.require_auth();
        let stored: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(VaultError::NotInitialized)?;
        if admin != stored {
            return Err(VaultError::Unauthorized);
        }
        match cap {
            Some(c) => env.storage().instance().set(&DataKey::LiquidityCap, &c),
            None => env.storage().instance().remove(&DataKey::LiquidityCap),
        }
        Ok(())
    }

    pub fn set_redeposit_enabled(
        env: Env,
        admin: Address,
        enabled: bool,
    ) -> Result<(), VaultError> {
        admin.require_auth();
        let stored: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(VaultError::NotInitialized)?;
        if admin != stored {
            return Err(VaultError::Unauthorized);
        }
        env.storage()
            .instance()
            .set(&DataKey::RedepositEnabled, &enabled);
        Ok(())
    }

    /// Deposit Circle Testnet USDC into either UserVault or OperatorFloatVault.
    pub fn deposit(
        env: Env,
        owner: Address,
        pool_kind: PoolKind,
        amount: i128,
    ) -> Result<i128, VaultError> {
        owner.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        if pool_kind == PoolKind::Operator {
            let op: Address = env
                .storage()
                .instance()
                .get(&DataKey::Operator)
                .ok_or(VaultError::NotInitialized)?;
            if owner != op {
                return Err(VaultError::Unauthorized);
            }
        }

        let token_client = Self::token(&env)?;
        token_client.transfer(&owner, &env.current_contract_address(), &amount);

        let mut pool = Self::get_pool(&env, pool_kind);
        let total_assets = Self::pool_total_assets(&pool);
        let shares = if pool.total_shares == 0 || total_assets == 0 {
            amount
        } else {
            amount
                .checked_mul(pool.total_shares)
                .ok_or(VaultError::InvalidAmount)?
                / total_assets
        };
        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        pool.total_principal += amount;
        pool.total_shares += shares;
        Self::set_pool(&env, pool_kind, &pool);

        if pool_kind == PoolKind::User {
            let mut pos = Self::get_user_pos(&env, &owner);
            pos.principal += amount;
            pos.shares += shares;
            Self::set_user_pos(&env, &owner, &pos);
        }

        env.events().publish(
            (Symbol::new(&env, "deposit"), owner),
            (pool_kind, amount, shares),
        );
        Ok(shares)
    }

    /// Distributes real USDC yield earned from the underlying strategy into a specific pool.
    /// Strict separation: yield for User never mixes with yield for Operator.
    pub fn accrue_yield(
        env: Env,
        funder: Address,
        pool_kind: PoolKind,
        amount: i128,
    ) -> Result<(), VaultError> {
        funder.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let token_client = Self::token(&env)?;
        token_client.transfer(&funder, &env.current_contract_address(), &amount);

        let mut pool = Self::get_pool(&env, pool_kind);
        pool.total_yield_accrued += amount;
        pool.total_yield_available += amount;
        Self::set_pool(&env, pool_kind, &pool);

        env.events().publish(
            (Symbol::new(&env, "yield_accrued"), pool_kind),
            amount,
        );
        Ok(())
    }

    /// Allocates up to `max_allowance` from UserVault into `darcy-channel` for an MPP session.
    /// Consumes accrued user yield FIRST, then principal. If `spend_yield_only` is true,
    /// `max_allowance` cannot exceed the user's accrued available yield.
    pub fn allocate_to_channel(
        env: Env,
        user: Address,
        channel_id: BytesN<32>,
        max_allowance: i128,
        spend_yield_only: bool,
    ) -> Result<(i128, i128), VaultError> {
        user.require_auth();
        if max_allowance <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        Self::check_liquidity(&env, max_allowance)?;

        let mut pool = Self::get_pool(&env, PoolKind::User);
        let mut pos = Self::get_user_pos(&env, &user);

        if pool.total_shares == 0 || pos.shares == 0 {
            return Err(VaultError::InsufficientBalance);
        }

        let total_assets = Self::pool_total_assets(&pool);
        let user_total_value = total_assets
            .checked_mul(pos.shares)
            .ok_or(VaultError::InvalidAmount)?
            / pool.total_shares;

        if max_allowance > user_total_value {
            return Err(VaultError::InsufficientBalance);
        }

        let available_yield = Self::user_accrued_yield(&pool, &pos);
        if spend_yield_only && max_allowance > available_yield {
            return Err(VaultError::InsufficientYield);
        }

        let yield_portion = if max_allowance <= available_yield {
            max_allowance
        } else {
            available_yield
        };
        let principal_portion = max_allowance - yield_portion;

        // Burn proportional shares
        let shares_to_burn = if max_allowance == user_total_value {
            pos.shares
        } else {
            let s = (max_allowance
                .checked_mul(pool.total_shares)
                .ok_or(VaultError::InvalidAmount)?
                + total_assets
                - 1)
                / total_assets;
            if s > pos.shares { pos.shares } else { s }
        };

        pos.shares -= shares_to_burn;
        pos.principal -= principal_portion;
        pos.yield_used += yield_portion;

        pool.total_shares -= shares_to_burn;
        pool.total_principal -= principal_portion;
        pool.total_yield_available -= yield_portion;

        Self::set_user_pos(&env, &user, &pos);
        Self::set_pool(&env, PoolKind::User, &pool);

        let channel_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::ChannelContract)
            .ok_or(VaultError::NotInitialized)?;

        let token_client = Self::token(&env)?;
        token_client.transfer(&env.current_contract_address(), &channel_addr, &max_allowance);

        env.events().publish(
            (Symbol::new(&env, "allocate_channel"), user, channel_id),
            (yield_portion, principal_portion),
        );

        Ok((yield_portion, principal_portion))
    }

    /// Called by `darcy-channel` during settlement to return unspent USDC to the user's
    /// claimable refund balance. Decoupled from vault redeposit so settlement NEVER fails
    /// if the yield pool is paused or full.
    pub fn return_unused(
        env: Env,
        caller: Address,
        user: Address,
        amount: i128,
    ) -> Result<(), VaultError> {
        caller.require_auth();
        let channel_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::ChannelContract)
            .ok_or(VaultError::NotInitialized)?;
        if caller != channel_addr {
            return Err(VaultError::Unauthorized);
        }
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let token_client = Self::token(&env)?;
        token_client.transfer(&caller, &env.current_contract_address(), &amount);

        let mut pos = Self::get_user_pos(&env, &user);
        pos.claimable_refund += amount;
        Self::set_user_pos(&env, &user, &pos);

        env.events()
            .publish((Symbol::new(&env, "refund_recorded"), user), amount);
        Ok(())
    }

    /// Separate, retry-safe redeposit of a user's claimable refund back into UserVault.
    /// If redeposit is unavailable (e.g., pool paused/full), refund remains untouched and withdrawable.
    pub fn redeposit_refund(env: Env, user: Address) -> Result<i128, VaultError> {
        user.require_auth();
        let enabled: bool = env
            .storage()
            .instance()
            .get(&DataKey::RedepositEnabled)
            .unwrap_or(true);
        if !enabled {
            return Err(VaultError::RedepositUnavailable);
        }

        let mut pos = Self::get_user_pos(&env, &user);
        let amount = pos.claimable_refund;
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let mut pool = Self::get_pool(&env, PoolKind::User);
        let total_assets = Self::pool_total_assets(&pool);
        let shares = if pool.total_shares == 0 || total_assets == 0 {
            amount
        } else {
            amount
                .checked_mul(pool.total_shares)
                .ok_or(VaultError::InvalidAmount)?
                / total_assets
        };

        pos.claimable_refund = 0;
        pos.principal += amount;
        pos.shares += shares;

        pool.total_principal += amount;
        pool.total_shares += shares;

        Self::set_user_pos(&env, &user, &pos);
        Self::set_pool(&env, PoolKind::User, &pool);

        env.events().publish(
            (Symbol::new(&env, "refund_redeposited"), user),
            (amount, shares),
        );
        Ok(shares)
    }

    /// Direct withdrawal of claimable refund USDC (always available even when redeposit fails).
    pub fn withdraw_refund(env: Env, user: Address, amount: i128) -> Result<i128, VaultError> {
        user.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let mut pos = Self::get_user_pos(&env, &user);
        if amount > pos.claimable_refund {
            return Err(VaultError::InsufficientBalance);
        }
        pos.claimable_refund -= amount;
        Self::set_user_pos(&env, &user, &pos);

        let token_client = Self::token(&env)?;
        token_client.transfer(&env.current_contract_address(), &user, &amount);

        env.events()
            .publish((Symbol::new(&env, "refund_withdrawn"), user), amount);
        Ok(amount)
    }

    /// Withdraw shares from either UserVault (owner only) or OperatorFloatVault (operator only).
    /// Hard invariant: Operator can NEVER touch UserVault shares.
    pub fn withdraw(
        env: Env,
        owner: Address,
        pool_kind: PoolKind,
        shares: i128,
    ) -> Result<i128, VaultError> {
        owner.require_auth();
        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let mut pool = Self::get_pool(&env, pool_kind);
        if pool.total_shares == 0 || shares > pool.total_shares {
            return Err(VaultError::InsufficientBalance);
        }

        let total_assets = Self::pool_total_assets(&pool);
        let payout = total_assets
            .checked_mul(shares)
            .ok_or(VaultError::InvalidAmount)?
            / pool.total_shares;

        Self::check_liquidity(&env, payout)?;

        match pool_kind {
            PoolKind::User => {
                let mut pos = Self::get_user_pos(&env, &owner);
                if shares > pos.shares {
                    return Err(VaultError::PoolIsolationViolation);
                }
                let yield_part = Self::user_accrued_yield(&pool, &pos)
                    .checked_mul(shares)
                    .unwrap_or(0)
                    / pos.shares;
                let principal_part = payout - yield_part;

                pos.shares -= shares;
                pos.principal = if pos.principal > principal_part {
                    pos.principal - principal_part
                } else {
                    0
                };
                Self::set_user_pos(&env, &owner, &pos);

                pool.total_shares -= shares;
                pool.total_yield_available -= yield_part;
                pool.total_principal -= principal_part;
                Self::set_pool(&env, PoolKind::User, &pool);
            }
            PoolKind::Operator => {
                let op: Address = env
                    .storage()
                    .instance()
                    .get(&DataKey::Operator)
                    .ok_or(VaultError::NotInitialized)?;
                if owner != op {
                    return Err(VaultError::Unauthorized);
                }
                let yield_part = pool
                    .total_yield_available
                    .checked_mul(shares)
                    .unwrap_or(0)
                    / pool.total_shares;
                let principal_part = payout - yield_part;

                pool.total_shares -= shares;
                pool.total_yield_available -= yield_part;
                pool.total_principal -= principal_part;
                Self::set_pool(&env, PoolKind::Operator, &pool);
            }
        }

        let token_client = Self::token(&env)?;
        token_client.transfer(&env.current_contract_address(), &owner, &payout);

        env.events().publish(
            (Symbol::new(&env, "withdraw"), owner),
            (pool_kind, shares, payout),
        );
        Ok(payout)
    }

    /// Operator claims ONLY surplus accrued yield from OperatorFloatVault to subsidize 4C route fees.
    /// Hard invariant: NEVER reads or touches PoolKind::User.
    pub fn claim_operator_yield(
        env: Env,
        operator: Address,
        amount: i128,
    ) -> Result<i128, VaultError> {
        operator.require_auth();
        let stored_op: Address = env
            .storage()
            .instance()
            .get(&DataKey::Operator)
            .ok_or(VaultError::NotInitialized)?;
        if operator != stored_op {
            return Err(VaultError::Unauthorized);
        }
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let mut op_pool = Self::get_pool(&env, PoolKind::Operator);
        if amount > op_pool.total_yield_available {
            return Err(VaultError::InsufficientYield);
        }

        op_pool.total_yield_available -= amount;
        Self::set_pool(&env, PoolKind::Operator, &op_pool);

        let token_client = Self::token(&env)?;
        token_client.transfer(&env.current_contract_address(), &operator, &amount);

        env.events()
            .publish((Symbol::new(&env, "operator_yield_claimed"), operator), amount);
        Ok(amount)
    }

    pub fn get_pool_state(env: Env, pool_kind: PoolKind) -> PoolState {
        Self::get_pool(&env, pool_kind)
    }

    pub fn get_user_position(env: Env, user: Address) -> UserPosition {
        Self::get_user_pos(&env, &user)
    }

    pub fn get_user_available_yield(env: Env, user: Address) -> i128 {
        let pool = Self::get_pool(&env, PoolKind::User);
        let pos = Self::get_user_pos(&env, &user);
        Self::user_accrued_yield(&pool, &pos)
    }

    pub fn get_apy_bps(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::ApyBps).unwrap_or(0)
    }

    pub fn scale_factor(_env: Env) -> i128 {
        SCALE
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    fn setup_vault() -> (
        Env,
        DarcyVaultClient<'static>,
        TokenClient<'static>,
        StellarAssetClient<'static>,
        Address,
        Address,
        Address,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let operator = Address::generate(&env);
        let channel = Address::generate(&env);
        let user = Address::generate(&env);

        let token_admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(token_admin);
        let token_addr = token_contract.address();
        let sac = StellarAssetClient::new(&env, &token_addr);
        let tok = TokenClient::new(&env, &token_addr);

        let vault_id = env.register(DarcyVault, ());
        let client = DarcyVaultClient::new(&env, &vault_id);
        client.initialize(&admin, &operator, &token_addr, &channel, &382);

        sac.mint(&user, &1_000_0000000);
        sac.mint(&operator, &5_000_0000000);
        sac.mint(&admin, &500_0000000);

        (env, client, tok, sac, admin, operator, channel, user)
    }

    #[test]
    fn test_deposit_and_withdraw_user_vault() {
        let (_env, client, tok, _sac, _admin, _op, _ch, user) = setup_vault();
        let shares = client.deposit(&user, &PoolKind::User, &500_0000000);
        assert_eq!(shares, 500_0000000);
        assert_eq!(tok.balance(&user), 500_0000000);

        let out = client.withdraw(&user, &PoolKind::User, &200_0000000);
        assert_eq!(out, 200_0000000);
        assert_eq!(tok.balance(&user), 700_0000000);
    }

    #[test]
    fn test_yield_first_allocation_and_spend_yield_only() {
        let (env, client, tok, _sac, admin, _op, channel, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &500_0000000);
        client.accrue_yield(&admin, &PoolKind::User, &5_0000000);

        assert_eq!(client.get_user_available_yield(&user), 5_0000000);

        let ch_id = BytesN::from_array(&env, &[7u8; 32]);
        // Exceeding yield when spend_yield_only = true MUST fail
        let res = client.try_allocate_to_channel(&user, &ch_id, &6_0000000, &true);
        assert_eq!(res, Err(Ok(VaultError::InsufficientYield)));

        // Within yield succeeds and consumes 0 principal
        let (y_used, p_used) = client.allocate_to_channel(&user, &ch_id, &4_0000000, &true);
        assert_eq!(y_used, 4_0000000);
        assert_eq!(p_used, 0);
        assert_eq!(tok.balance(&channel), 4_0000000);

        // Next allocation uses remaining 1 USDC yield first, then 9 USDC principal
        let ch_id2 = BytesN::from_array(&env, &[8u8; 32]);
        let (y2, p2) = client.allocate_to_channel(&user, &ch_id2, &10_0000000, &false);
        assert_eq!(y2, 1_0000000);
        assert_eq!(p2, 9_0000000);
    }

    #[test]
    fn test_scenario_7_operator_cannot_touch_user_vault_shares() {
        let (_env, client, _tok, _sac, admin, operator, _ch, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &500_0000000);
        client.accrue_yield(&admin, &PoolKind::User, &10_0000000);

        // Operator tries to withdraw from User pool -> PoolIsolationViolation
        let res = client.try_withdraw(&operator, &PoolKind::User, &100_0000000);
        assert_eq!(res, Err(Ok(VaultError::PoolIsolationViolation)));

        // Operator tries to claim yield when Operator pool has 0 yield -> InsufficientYield
        let res2 = client.try_claim_operator_yield(&operator, &1_0000000);
        assert_eq!(res2, Err(Ok(VaultError::InsufficientYield)));

        // User pool remains completely untouched
        let u_pool = client.get_pool_state(&PoolKind::User);
        assert_eq!(u_pool.total_principal, 500_0000000);
        assert_eq!(u_pool.total_yield_available, 10_0000000);
    }

    #[test]
    fn test_operator_float_yield_claim_isolated_from_user() {
        let (_env, client, tok, _sac, admin, operator, _ch, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &500_0000000);
        client.deposit(&operator, &PoolKind::Operator, &1_000_0000000);
        client.accrue_yield(&admin, &PoolKind::Operator, &3_0700000);

        let before = tok.balance(&operator);
        let claimed = client.claim_operator_yield(&operator, &1_5000000);
        assert_eq!(claimed, 1_5000000);
        assert_eq!(tok.balance(&operator), before + 1_5000000);

        // User vault untouched
        assert_eq!(client.get_pool_state(&PoolKind::User).total_principal, 500_0000000);
    }

    #[test]
    fn test_scenario_8_liquidity_full_precheck_fails_honestly() {
        let (env, client, _tok, _sac, admin, _op, _ch, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &500_0000000);
        // Simulate Blend pool liquidity cap of 2 USDC
        client.set_liquidity_cap(&admin, &Some(2_0000000));

        let ch_id = BytesN::from_array(&env, &[9u8; 32]);
        let res = client.try_allocate_to_channel(&user, &ch_id, &5_0000000, &false);
        assert_eq!(res, Err(Ok(VaultError::InsufficientLiquidity)));
    }

    #[test]
    fn test_scenario_9_refund_withdrawable_when_redeposit_fails() {
        let (env, client, tok, _sac, admin, _op, channel, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &100_0000000);
        let ch_id = BytesN::from_array(&env, &[10u8; 32]);
        client.allocate_to_channel(&user, &ch_id, &20_0000000, &false);

        // Disable redeposit (simulating pool paused/full)
        client.set_redeposit_enabled(&admin, &false);

        // Settlement returns 15 USDC unused -> MUST succeed
        client.return_unused(&channel, &user, &15_0000000);
        assert_eq!(client.get_user_position(&user).claimable_refund, 15_0000000);

        // Auto-redeposit fails cleanly without losing funds
        let redep = client.try_redeposit_refund(&user);
        assert_eq!(redep, Err(Ok(VaultError::RedepositUnavailable)));
        assert_eq!(client.get_user_position(&user).claimable_refund, 15_0000000);

        // User withdraws refund directly
        let before = tok.balance(&user);
        let w = client.withdraw_refund(&user, &15_0000000);
        assert_eq!(w, 15_0000000);
        assert_eq!(tok.balance(&user), before + 15_0000000);
        assert_eq!(client.get_user_position(&user).claimable_refund, 0);
    }

    #[test]
    fn test_refund_redeposit_happy_path() {
        let (env, client, _tok, _sac, _admin, _op, channel, user) = setup_vault();
        client.deposit(&user, &PoolKind::User, &100_0000000);
        let ch_id = BytesN::from_array(&env, &[11u8; 32]);
        client.allocate_to_channel(&user, &ch_id, &20_0000000, &false);

        client.return_unused(&channel, &user, &12_0000000);
        let shares = client.redeposit_refund(&user);
        assert_eq!(shares, 12_0000000);
        assert_eq!(client.get_user_position(&user).claimable_refund, 0);
        assert_eq!(client.get_user_position(&user).principal, 92_0000000);
    }

    #[test]
    fn test_non_channel_cannot_call_return_unused() {
        let (_env, client, _tok, _sac, _admin, operator, _ch, user) = setup_vault();
        let res = client.try_return_unused(&operator, &user, &1_0000000);
        assert_eq!(res, Err(Ok(VaultError::Unauthorized)));
    }

    #[test]
    fn test_non_operator_cannot_deposit_into_operator_pool() {
        let (_env, client, _tok, _sac, _admin, _op, _ch, user) = setup_vault();
        let res = client.try_deposit(&user, &PoolKind::Operator, &10_0000000);
        assert_eq!(res, Err(Ok(VaultError::Unauthorized)));
    }
}
