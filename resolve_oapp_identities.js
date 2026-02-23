/**
 * Resolve Top OApp Identities via RPC
 * Only attempts resolution for OApps with significant transaction counts
 */

const { ethers } = require('ethers');

// Top OApps from fresh analysis
const TOP_OAPPS = [
    { address: '0xc5fed7c8ccc75d8a72b601a66dffd7a489073f0b', chain: 'base', txs: 2429 },
    { address: '0x7130e2563974219f3dd152575c7468d7c2ad0d96', chain: 'ethereum', txs: 2213 },
    { address: '0xa15d5c95b7c0eecac06f673ad390ad6066705af7', chain: 'bera', txs: 905 },
    { address: '0x4ad11f4d6b4626e426fbe88e8f1c78f469ca33be', chain: 'ethereum', txs: 880 },
    { address: '0x92db5a14a520eee59499261e83c27fa135f43bc8', chain: 'base', txs: 250 }
];

// RPC endpoints
const RPCS = {
    base: 'https://mainnet.base.org',
    ethereum: 'https://eth.llamarpc.com',
    bera: 'https://rpc.berachain.com'
};

// Standard ERC20 ABI for name/symbol/decimals
const ERC20_ABI = [
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)'
];

async function resolveOApp(oapp) {
    console.log(`\nResolving: ${oapp.address} (${oapp.chain}, ${oapp.txs} txs)`);

    const rpcUrl = RPCS[oapp.chain];
    if (!rpcUrl) {
        console.log(`  [SKIP] No RPC for chain: ${oapp.chain}`);
        return { ...oapp, status: 'NO_RPC', name: null, symbol: null };
    }

    try {
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const contract = new ethers.Contract(oapp.address, ERC20_ABI, provider);

        // Try to get token metadata
        let name = null, symbol = null, decimals = null;

        try { name = await contract.name(); } catch { }
        try { symbol = await contract.symbol(); } catch { }
        try { decimals = await contract.decimals(); } catch { }

        if (symbol) {
            console.log(`  ✓ SUCCESS: ${symbol} (${name || 'Unknown Name'})`);
            return { ...oapp, status: 'SUCCESS', name, symbol, decimals: Number(decimals) };
        } else {
            console.log(`  ⚠ METADATA_FAILED: Contract exists but no ERC20 methods`);
            return { ...oapp, status: 'METADATA_FAILED', name: null, symbol: null };
        }
    } catch (e) {
        console.log(`  ✗ RPC_ERROR: ${e.message.slice(0, 50)}`);
        return { ...oapp, status: 'RPC_ERROR', name: null, symbol: null };
    }
}

async function main() {
    console.log('═══════════════════════════════════════════════════════════════');
    console.log('   OAPP IDENTITY RESOLUTION (RPC Verification)');
    console.log('═══════════════════════════════════════════════════════════════');

    const results = [];

    for (const oapp of TOP_OAPPS) {
        const result = await resolveOApp(oapp);
        results.push(result);
    }

    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('   SUMMARY');
    console.log('═══════════════════════════════════════════════════════════════');

    const success = results.filter(r => r.status === 'SUCCESS');
    const failed = results.filter(r => r.status !== 'SUCCESS');

    console.log(`\nSuccessfully Identified (${success.length}):`);
    success.forEach(r => {
        console.log(`  - ${r.symbol}: ${r.address.slice(0, 10)}... (${r.txs} txs)`);
    });

    console.log(`\nFailed to Identify (${failed.length}):`);
    failed.forEach(r => {
        console.log(`  - ${r.address.slice(0, 10)}... | ${r.chain} | ${r.txs} txs | ${r.status}`);
    });

    // Save results
    const fs = require('fs');
    const path = require('path');
    fs.writeFileSync(
        path.join(__dirname, 'oapp_identities.json'),
        JSON.stringify(results, null, 2)
    );
    console.log('\nResults saved to: oapp_identities.json');
}

main().catch(console.error);
