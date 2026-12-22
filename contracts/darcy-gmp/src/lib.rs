#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, Address, Bytes, Env, IntoVal, String, Symbol, Val, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AxelarToken {
    pub address: Address,
    pub amount: i128,
}

#[contract]
pub struct DarcyGmpDispatcher;

#[contractimpl]
impl DarcyGmpDispatcher {
    /// Atomically pays Axelar GasService AND invokes Axelar Gateway `call_contract`
    /// in the SAME Soroban transaction so Axelar relayers link the gas payment to
    /// the emitted `contract_called` event without INSUFFICIENT_GAS errors.
    pub fn send_with_gas(
        env: Env,
        sender: Address,
        gateway: Address,
        gas_service: Address,
        gas_token: Address,
        gas_amount: i128,
        destination_chain: String,
        destination_address: String,
        payload: Bytes,
    ) {
        sender.require_auth();

        let token = AxelarToken {
            address: gas_token,
            amount: gas_amount,
        };
        let empty_meta = Bytes::new(&env);

        // 1. Pay Axelar GMP gas FIRST in the same TX (sender = this contract as GMP caller)
        let pay_args: Vec<Val> = (
            env.current_contract_address(),
            destination_chain.clone(),
            destination_address.clone(),
            payload.clone(),
            sender.clone(),
            token,
            empty_meta,
        )
            .into_val(&env);
        env.invoke_contract::<()>(&gas_service, &Symbol::new(&env, "pay_gas"), pay_args);

        // 2. Dispatch GMP message on Axelar Gateway in the exact same TX
        let call_args: Vec<Val> = (
            env.current_contract_address(),
            destination_chain,
            destination_address,
            payload,
        )
            .into_val(&env);
        env.invoke_contract::<()>(&gateway, &Symbol::new(&env, "call_contract"), call_args);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[contract]
    pub struct MockGasService;

    #[contractimpl]
    impl MockGasService {
        pub fn pay_gas(
            env: Env,
            _sender: Address,
            _dest_chain: String,
            _dest_addr: String,
            _payload: Bytes,
            _spender: Address,
            token: AxelarToken,
            _metadata: Bytes,
        ) {
            env.storage().instance().set(&Symbol::new(&env, "paid"), &token.amount);
        }

        pub fn paid(env: Env) -> i128 {
            env.storage().instance().get(&Symbol::new(&env, "paid")).unwrap_or(0)
        }
    }

    #[contract]
    pub struct MockGateway;

    #[contractimpl]
    impl MockGateway {
        pub fn call_contract(
            env: Env,
            _caller: Address,
            dest_chain: String,
            _dest_addr: String,
            _payload: Bytes,
        ) {
            env.storage().instance().set(&Symbol::new(&env, "called"), &dest_chain);
        }

        pub fn last_chain(env: Env) -> String {
            env.storage()
                .instance()
                .get(&Symbol::new(&env, "called"))
                .unwrap_or(String::from_str(&env, ""))
        }
    }

    #[test]
    fn test_atomic_pay_gas_and_call_contract_same_tx() {
        let env = Env::default();
        env.mock_all_auths();

        let sender = Address::generate(&env);
        let gas_tok = Address::generate(&env);
        let gas_id = env.register(MockGasService, ());
        let gw_id = env.register(MockGateway, ());
        let gmp_id = env.register(DarcyGmpDispatcher, ());

        let client = DarcyGmpDispatcherClient::new(&env, &gmp_id);
        client.send_with_gas(
            &sender,
            &gw_id,
            &gas_id,
            &gas_tok,
            &50_000_000,
            &String::from_str(&env, "base-sepolia"),
            &String::from_str(&env, "0x58377A7e942E75bB1284B51b48D84601f95304A4"),
            &Bytes::from_slice(&env, b"darcy-escrow"),
        );

        let gas_client = MockGasServiceClient::new(&env, &gas_id);
        let gw_client = MockGatewayClient::new(&env, &gw_id);
        assert_eq!(gas_client.paid(), 50_000_000);
        assert_eq!(gw_client.last_chain(), String::from_str(&env, "base-sepolia"));
    }
}
