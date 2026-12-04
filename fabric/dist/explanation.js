"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const client_1 = require("./client");
const common_1 = require("./common");
async function main() {
    const { record, salt } = JSON.parse((0, node_fs_1.readFileSync)(process.argv[2], "utf8"));
    const body = Buffer.from((0, common_1.canonical)(record));
    const nonce = Buffer.from(salt, "hex");
    (0, common_1.requireThat)(nonce.length === 32, "Invalid salt");
    const id = (0, common_1.commitment)("Bank1", "explanation", body, nonce);
    const peers = [(0, client_1.client)(1), (0, client_1.client)(5)];
    async function receipt(peer) {
        const result = Buffer.from(await peer.contract.evaluateTransaction("get", id));
        return result.length ? JSON.parse(result.toString()) : null;
    }
    try {
        let expected = await receipt(peers[0]);
        let block;
        if (!expected) {
            const tx = await peers[0].contract.submitAsync("anchor", {
                arguments: [id, "explanation"], transientData: { record: body, salt: nonce },
            });
            const status = await tx.getStatus();
            (0, common_1.requireThat)(status.successful, "Fabric commit failed");
            block = status.blockNumber.toString();
            expected = JSON.parse(Buffer.from(tx.getResult()).toString());
            (0, common_1.requireThat)(expected.txid === status.transactionId, "Unexpected transaction ID");
        }
        const until = Date.now() + 12_000;
        for (const peer of peers) {
            while (true) {
                const stored = await receipt(peer);
                if (stored && stored.txid === expected.txid && stored.commitment === id && stored.kind === "explanation")
                    break;
                (0, common_1.requireThat)(Date.now() < until, "Receipt was not found on both peers");
                await new Promise(resolve => setTimeout(resolve, 200));
            }
        }
        console.log(JSON.stringify({ ...expected, block, verified_peers: 2 }));
    }
    finally {
        peers.forEach(peer => peer.close());
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
