export interface VaultPool {
  total_principal: bigint;
  total_yield_available: bigint;
  total_shares: bigint;
}

// Mirror the vault's integer payout calculation in base units. Refunds are
// held separately and can only be withdrawn through withdraw_refund.
export function redemptionValue(shares: bigint, pool: VaultPool) {
  if (pool.total_shares === 0n && shares === 0n) return 0n;
  if (shares < 0n || shares > pool.total_shares) throw new Error("Invalid share balance");
  return shares * (pool.total_principal + pool.total_yield_available) / pool.total_shares;
}

export function sharesForWithdrawal(requested: bigint, owned: bigint, pool: VaultPool) {
  const available = redemptionValue(owned, pool);
  if (requested <= 0n || requested > available) {
    throw new Error("Enter a positive amount within your withdrawable balance.");
  }
  if (requested === available) return owned;

  // The contract rounds payout down. Round the share count up and verify
  // that the target is representable at the current price before signing.
  const assets = pool.total_principal + pool.total_yield_available;
  const shares = (requested * pool.total_shares + assets - 1n) / assets;
  if (redemptionValue(shares, pool) !== requested) {
    throw new Error("This amount cannot be redeemed exactly at the current share price. Choose a different amount.");
  }
  return shares;
}
