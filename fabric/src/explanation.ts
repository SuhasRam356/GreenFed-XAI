import { readFileSync } from "node:fs";
import { client } from "./client";
import { canonical, commitment, requireThat } from "./common";

async function main() {
  const { record, salt } = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const body = Buffer.from(canonical(record));
  const nonce = Buffer.from(salt, "hex");
  requireThat(nonce.length === 32, "Invalid salt");
  const id = commitment("Bank1", "explanation", body, nonce);
  const peers = [client(1), client(5)];
  async function receipt(peer: typeof peers[number]) {
    const result = Buffer.from(await peer.contract.evaluateTransaction("get", id));
    return result.length ? JSON.parse(result.toString()) : null;
  }
  try {
    let expected = await receipt(peers[0]);
    let block: string | undefined;
    if (!expected) {
      const tx = await peers[0].contract.submitAsync("anchor", {
        arguments: [id, "explanation"], transientData: { record: body, salt: nonce },
      });
      const status = await tx.getStatus();
      requireThat(status.successful, "Fabric commit failed");
      block = status.blockNumber.toString();
      expected = JSON.parse(Buffer.from(tx.getResult()).toString());
      requireThat(expected.txid === status.transactionId, "Unexpected transaction ID");
    }
    const until = Date.now() + 12_000;
    for (const peer of peers) {
      while (true) {
        const stored = await receipt(peer);
        if (stored && stored.txid === expected.txid && stored.commitment === id && stored.kind === "explanation") break;
        requireThat(Date.now() < until, "Receipt was not found on both peers");
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    }
    console.log(JSON.stringify({ ...expected, block, verified_peers: 2 }));
  } finally {
    peers.forEach(peer => peer.close());
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
