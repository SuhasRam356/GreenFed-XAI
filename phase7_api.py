"""FastAPI server for the GreenFed-XAI Phase 7 interactive dashboard."""
import sys
from pathlib import Path
from typing import Any

PROJECT = Path(__file__).resolve().parent
for extra in (PROJECT / "runtime" / "phase3_lib", PROJECT / "runtime" / "phase4_lib", PROJECT / "runtime" / "phase7_lib"):
    if extra.exists() and str(extra) not in sys.path:
        sys.path.append(str(extra))
if str(PROJECT) not in sys.path:
    sys.path.insert(0, str(PROJECT))

from fastapi import FastAPI, HTTPException, Query, Header
import json, logging, secrets, subprocess, threading
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import phase7

app = FastAPI(title="GreenFed-XAI Phase 7 API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ExplainRequest(BaseModel):
    model_key: str = "fabric_2_fixed"
    rating_tier: float = Field(ge=0, le=4)
    years_to_maturity: float = Field(ge=1, le=30)
    coupon_pct: float = Field(ge=0, le=20)
    carbon_score: float = Field(ge=-50, le=120)
    controversies: float = Field(ge=0, le=10)


class TamperVerifyRequest(BaseModel):
    commitment: str = Field(pattern=r"^[0-9a-f]{64}$")
    record: Any


@app.get("/api/health")
def api_health():
    models = phase7.available_models()
    return {
        "status": "ok",
        "models": [
            {"key": k, "label": v["label"], "short_label": v["short_label"]}
            for k, v in models.items()
        ],
        "background_version": phase7.BACKGROUND_VERSION,
        "tolerance_bp": phase7.TOLERANCE_BP,
    }


@app.get("/api/bonds")
def api_bonds(
    split: str = Query("test"),
    bank: str = Query("ALL"),
    search: str = Query(""),
    missing_only: bool = Query(False),
    limit: int = Query(60, ge=1, le=250),
    offset: int = Query(0, ge=0),
):
    return phase7.list_bonds(split=split, bank=bank, search=search, missing_only=missing_only, limit=limit, offset=offset)


@app.get("/api/trace/{bond_id}")
def api_trace(bond_id: str, model_key: str = Query("fabric_2_fixed")):
    try:
        return phase7.build_bond_trace(bond_id=bond_id, model_key=model_key)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Bond not found: {exc}") from exc


@app.post("/api/explain")
def api_explain(req: ExplainRequest):
    return phase7.explain_custom(
        {
            "rating_tier": req.rating_tier,
            "years_to_maturity": req.years_to_maturity,
            "coupon_pct": req.coupon_pct,
            "carbon_score": req.carbon_score,
            "controversies": req.controversies,
        },
        model_key=req.model_key,
    )


@app.get("/api/benchmarks")
def api_benchmarks():
    return phase7.benchmarks_payload()


@app.get("/api/screening")
def api_screening():
    return phase7.screening_payload()


@app.get("/api/audit")
def api_audit():
    return phase7.audit_payload()


@app.post("/api/audit/verify")
def api_audit_verify(req: TamperVerifyRequest):
    try:
        return phase7.verify_tamper(req.commitment, req.record)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/evidence/save")
def api_save_evidence(bond_id: str = Query("P009-B00"), model_key: str = Query("fabric_2_fixed")):
    path = phase7.save_phase7_evidence(bond_id=bond_id, model_key=model_key)
    return {"saved_path": str(path)}


_anchor_lock = threading.Lock()

@app.post("/api/evidence/anchor")
def anchor_explanation(bond_id: str, model_key: str, x_greenfed_action: str = Header("")):
    if x_greenfed_action != "anchor":
        raise HTTPException(403, "Explicit dashboard action required")
    if not _anchor_lock.acquire(blocking=False):
        raise HTTPException(409, "Another verification is running. Please retry shortly.")
    try:
        try:
            path = phase7.save_phase7_evidence(bond_id, model_key)
        except KeyError as exc:
            raise HTTPException(404, "Unknown bond or model") from exc
        bundle = json.loads(path.read_text(encoding="utf-8"))
        if not bundle["within_tolerance"]:
            raise HTTPException(409, "Explanation failed its additivity check")
        record = dict(bundle, method="Exact interventional SHAP", base_bp=bundle["base_value_bp"],
                      contributions=[dict(c, bp=c["shap_bp"]) for c in bundle["contributions"]])
        packet = path.with_suffix(".anchor.json")
        if not packet.exists():
            pending = packet.with_suffix(".tmp")
            pending.write_text(json.dumps({"record": record, "salt": secrets.token_hex(32)}), encoding="utf-8")
            pending.replace(packet)
        elif json.loads(packet.read_text(encoding="utf-8"))["record"] != record:
            raise HTTPException(409, "Saved evidence differs from the current explanation")
        run = subprocess.run([sys.executable,"-B",str(PROJECT/"fabric/network.py"),"--explanation",str(packet)],
                             cwd=PROJECT,capture_output=True,text=True,timeout=240)
        if run.returncode:
            logging.error("Fabric anchor failed: %s", run.stderr[-1800:])
            raise HTTPException(503, "Fabric could not verify this explanation. Check the API log and retry.")
        receipt = json.loads(run.stdout.strip().splitlines()[-1])
        path.with_suffix(".receipt.json").write_text(json.dumps(receipt,indent=2),encoding="utf-8")
        return receipt
    finally:
        _anchor_lock.release()

DIST = PROJECT / "frontend" / "dist"
if DIST.exists():
    assets = DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}")
    def spa_fallback(full_path: str):
        candidate = (DIST / full_path).resolve()
        if not candidate.is_relative_to(DIST.resolve()) or full_path.startswith("api/"):
            raise HTTPException(404, "Unknown resource")
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(DIST / "index.html")


if __name__ == "__main__":
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
