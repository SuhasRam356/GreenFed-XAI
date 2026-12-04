import {useState,useEffect, useRef, ReactNode} from "react";
import {createRoot} from "react-dom/client";
import {Layers3,Activity,ChartNoAxesColumn,ScrollText,Waypoints,ShieldCheck,Database,Leaf,ChevronRight,Search,Fingerprint} from "lucide-react";
import {request,useResource,Trace,Receipt,Comparison} from "./data";
import "./style.css";

const sections=["Bond explorer","Model comparison","Audit trail"] as const;
const slugs=["bonds","models","audit"];
const n=(v:number)=>v.toFixed(2);
function Panel({title,children}:{title:string;children:ReactNode}){return <section className="panel"><h2>{title}</h2>{children}</section>}
function Status({error,retry}:{error?:string;retry:()=>void}){return <div role="status" className="notice">{error?<>{error} <button onClick={retry}>Retry</button></>:"Loading research data…"}</div>}
function Waterfall({t,inspect}:{t:Trace;inspect:()=>void}){
 const exp=t.explanation;let running=exp.base_value_bp;
 const bars=[...exp.contributions];
 function row(label:string,start:number,end:number,tone:string,value:string,feature?:string){return {label,start,end,tone,value,feature}}
 const rows=[row("Background mean",0,running,"neutral",n(running))];
 for(const c of bars.sort((a,b)=>Math.abs(b.shap_bp)-Math.abs(a.shap_bp))){const prev=running;running+=c.shap_bp;rows.push(row(c.label,prev,running,c.shap_bp>=0?"up":"down",(c.shap_bp>=0?"+":"")+n(c.shap_bp),c.feature))}
 rows.push(row("Predicted spread",0,exp.predicted_bp,"total",n(exp.predicted_bp)));
 const min=Math.min(0,...rows.flatMap(r=>[r.start,r.end])),max=Math.max(1,...rows.flatMap(r=>[r.start,r.end]));
 return <Panel title="What shaped this prediction?"><p className="sub">Exact SHAP contributions · basis points</p><div className="waterfall">{rows.map(r=>{
   const carbon=r.feature==="carbon_score";
   const contents=<><span>{carbon && t.bond.carbon_imputed?"Imputed carbon score":r.label}{carbon && <ChevronRight size={13} aria-hidden="true"/>}</span><span className="track"><i className={r.tone} style={{left:100*(Math.min(r.start,r.end)-min)/(max-min)+"%",width:Math.max(.35,100*Math.abs(r.end-r.start)/(max-min))+"%"}}/></span><b>{r.value}</b></>;
   return carbon
     ? <button key={r.label} className="chartrow carbon-link" aria-controls="carbon-reading" aria-label={`Inspect carbon evidence for ${t.bond.bond_id}, contribution ${r.value} basis points`} onClick={inspect}>{contents}</button>
     : <div key={r.label} className="chartrow">{contents}</div>;
 })}</div><small>Background · {exp.background_size} training bonds</small></Panel>
}
function Detail({t,model}:{t:Trace;model:string}){
 const [message,set]=useState(""),[busy,setBusy]=useState(false);
 async function anchor(){setBusy(true);set("Starting Fabric and checking both peers…");try{const r=await request<Receipt>("/api/evidence/anchor?"+new URLSearchParams({bond_id:t.bond.bond_id,model_key:model}),{method:"POST",headers:{"X-GreenFed-Action":"anchor"}});set("Verified on both peers · "+r.txid)}catch(e){set((e as Error).message)}finally{setBusy(false)}}
 const evidence=useRef<HTMLDetailsElement>(null);
 function inspect(){
   const panel=evidence.current;
   if(!panel)return;
   panel.open=true;
   panel.querySelector("summary")?.focus({preventScroll:true});
   panel.scrollIntoView({block:"center"});
 }
 const delta=t.explanation.predicted_bp-t.bond.actual_spread_bp;
 return <><section className="summary"><div><span className="tag"><Activity size={15}/> Federated prediction</span><h2>{n(t.explanation.predicted_bp)} <em>bp</em></h2><span>{t.bond.bond_id} · {t.bond.bank_id}</span></div><div><small>Observed spread</small><strong>{n(t.bond.actual_spread_bp)} bp</strong><small>Prediction error</small><strong>{delta>0?"+":""}{n(delta)} bp</strong></div></section><div className="columns"><Waterfall t={t} inspect={inspect}/><Panel title="Environmental evidence"><span className="pill"><Leaf size={15}/>{t.bond.carbon_imputed?"Imputed score":"Solar project"}</span><h3>{n(t.inputs.carbon_score)} <small>/ 100</small></h3><dl><dt>Device</dt><dd>{t.device.device_id}</dd><dt>Reading age</dt><dd>{t.bond.reading_age_minutes===null?"Unavailable":t.bond.reading_age_minutes+" min"}</dd><dt>Signature</dt><dd>{t.reading.crypto_check.signature_valid?"Verified":"Unavailable"}</dd></dl><details id="carbon-reading" ref={evidence}><summary>{t.bond.carbon_imputed?"Inspect imputation":"Inspect signed reading"}</summary>
 {t.reading.envelope ? <><p>Signed payload for {t.bond.bond_id}</p><pre>{JSON.stringify(t.reading.envelope.payload,null,2)}</pre><p>Ed25519 signature</p><code>{t.reading.envelope.signature}</code><p>Reading SHA-256</p><code>{t.reading.crypto_check.computed_sha256}</code></>
 : <p>No eligible sensor reading was available when {t.bond.bond_id} was priced. The model used its configured carbon score of {t.inputs.carbon_score}.</p>}</details></Panel></div><Panel title="Prediction provenance"><p>Round {t.model.round} · model <code>{t.model.model_hash.slice(0,16)}…</code></p><button className="primary" disabled={busy} onClick={anchor}><Fingerprint size={16}/>Anchor &amp; verify explanation</button><p role="status" className="wrap">{message}</p></Panel></>
}
function Explorer({bond,model,change,models}:{bond:string;model:string;change:(k:string,v:string)=>void;models:{key:string;short_label:string}[]}){
 const [q,search]=useState(""),[offset,page]=useState(0);
 const list=useResource<{items:{bond_id:string}[];total:number}>("/api/bonds?"+new URLSearchParams({search:q,offset:String(offset),limit:"40"}));
 const trace=useResource<Trace>("/api/trace/"+encodeURIComponent(bond)+"?model_key="+encodeURIComponent(model));
 return <><div className="controls"><label><span><Search size={14}/>Find a bond</span><input value={q} placeholder="Bond, project or bank" onChange={e=>{search(e.target.value);page(0)}}/></label><label><span>Selected bond</span><select value={bond} onChange={e=>change("bond",e.target.value)}>{[...new Set([bond,...(list.data?.items??[]).map(x=>x.bond_id)])].map(x=><option key={x}>{x}</option>)}</select></label><label><span>Prediction model</span><select value={model} onChange={e=>change("model",e.target.value)}>{models.map(m=><option key={m.key} value={m.key}>{m.short_label}</option>)}</select></label></div>{list.data?<div className="pager"><span>{list.data.total?offset+1:0}–{offset+list.data.items.length} of {list.data.total.toLocaleString()} matches</span><button disabled={!offset} onClick={()=>page(offset-40)}>Previous</button><button disabled={offset+40>=list.data.total} onClick={()=>page(offset+40)}>Next</button></div>:<Status {...list}/>}
 {trace.data?<Detail key={bond+model} t={trace.data} model={model}/>:<Status {...trace}/>}</>
}
function Models(){
 const res=useResource<Comparison>("/api/benchmarks");const [noisy,set]=useState(2);
 if(!res.data)return <Status {...res}/>;
 const rows=res.data.phase6.filter(r=>r.noisy_banks===noisy&&!r.ledger);
 const metrics=res.data.phase3_by_effect["-0.8"].rows.filter(r=>r.features==="all_five"||r.model==="training_mean");
 const unique=metrics.filter((r,i)=>metrics.findIndex(m=>m.model===r.model)===i);
 return <><Panel title="Update screening"><div className="seg" aria-label="Noisy bank count">{[0,1,2].map(i=><button aria-pressed={noisy===i} key={i} onClick={()=>set(i)}>{i} noisy {i===1?"bank":"banks"}</button>)}</div><p className="sub">Test RMSE · 1,500 held-out bonds · lower is better</p>{rows.map(r=><div className="chartrow" key={r.policy}><span>{{plain:"Unscreened",fixed:"Fixed threshold",calibrated:"Calibrated"}[r.policy]}</span><div className="track"><i className={r.policy==="plain"?"neutral":"up"} style={{width:r.rmse_bp/Math.max(...rows.map(x=>x.rmse_bp))*100+"%"}}/></div><b>{n(r.rmse_bp)}</b></div>)}</Panel><Panel title="Centralized benchmarks"><div className="scroll"><table><thead><tr>{["Model","RMSE (bp)","MAE (bp)","MAPE (%)"].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{unique.map(r=><tr key={r.model}><td>{r.model.replaceAll("_"," ")}</td><td>{n(r.rmse_bp)}</td><td>{n(r.mae_bp)}</td><td>{n(r.mape_pct)}</td></tr>)}</tbody></table></div></Panel></>
}
function Audit(){
 const res=useResource<{evidence_records:Receipt[]}>("/api/audit");
 const [id,select]=useState(""),[result,set]=useState("");const sequence=useRef(0);
 if(!res.data)return <Status {...res}/>;
 const rows=res.data.evidence_records,r=rows.find(x=>x.commitment===id)??rows[0];
 if(!r)return <p>No archived receipts.</p>;
 async function verify(){const token=++sequence.current;try{const v=await request<{matches:boolean}>("/api/audit/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({commitment:r.commitment,record:r.record})});if(token===sequence.current)set(v.matches?"Saved evidence matches the archived commitment.":"Commitment mismatch.")}catch(e){if(token===sequence.current)set((e as Error).message)}}
 return <Panel title="Fabric receipt archive"><label>Evidence record<select value={r.commitment} onChange={e=>{sequence.current++;select(e.target.value);set("")}}>{rows.map(x=><option key={x.commitment} value={x.commitment}>{x.kind} · {x.bank} · block {x.block}</option>)}</select></label><dl><dt>Channel</dt><dd>greenfed</dd><dt>Transaction</dt><dd><code>{r.txid}</code></dd><dt>Commitment</dt><dd><code>{r.commitment}</code></dd></dl><button className="primary" onClick={verify}><ShieldCheck size={16}/>Check saved evidence</button><p role="status">{result}</p><details><summary>View evidence record</summary><pre>{JSON.stringify(r.record,null,2)}</pre></details></Panel>
}
function App(){
 const [url,setUrl]=useState(()=>new URL(location.href));useEffect(()=>{const sync=()=>setUrl(new URL(location.href));window.addEventListener("popstate",sync);return()=>window.removeEventListener("popstate",sync)},[]);
 function change(k:string,v:string){const dest=new URL(location.href);dest.searchParams.set(k,v);history.pushState({}, "",dest);setUrl(dest)}
 const tab=Math.max(0,slugs.indexOf(url.searchParams.get("view")??"bonds"));
 const health=useResource<{models:{key:string;short_label:string}[]}>("/api/health");
 const icons=[Layers3,ChartNoAxesColumn,ScrollText];const descriptions=["Explore a held-out bond and trace the evidence behind its predicted yield spread.","Compare model errors across the same simulated portfolios.","Inspect saved commitments and verify the evidence behind each transaction."];
 return <div className="shell"><aside><a className="brand" href="?view=bonds"><Waypoints size={29}/>GreenFed<span>XAI</span></a><nav>{sections.map((s,i)=>{const Icon=icons[i];return <button key={s} aria-current={tab===i?"page":undefined} onClick={()=>change("view",slugs[i])}><Icon size={18}/>{s}</button>})}</nav><div className="foot"><Database size={16}/>Synthetic portfolio<br/>Seed 42 · 8 banks</div></aside><main><header><span>Workspace <ChevronRight size={13}/> {sections[tab]}</span><span className="pill"><i className="dot"/>{health.data?"API connected":health.error?"API offline":"Connecting"}</span></header><article><h1>{sections[tab]}</h1><p className="intro">{descriptions[tab]}</p>{tab===0?(health.data?<Explorer bond={url.searchParams.get("bond")??"P009-B00"} model={url.searchParams.get("model")??"fabric_2_fixed"} models={health.data.models} change={change}/>:<Status {...health}/>):tab===1?<Models/>:<Audit/>}</article></main></div>
}
createRoot(document.getElementById("root")!).render(<App/>);
