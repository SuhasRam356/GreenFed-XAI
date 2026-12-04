import {useEffect,useState} from "react";
export async function request<T>(url:string,options?:RequestInit):Promise<T>{
  const r=await fetch(url,options);
  if(!r.ok){const body=await r.json().catch(()=>({}));throw Error(typeof body.detail==="string"?body.detail:"Request failed ("+r.status+")");}
  return r.json();
}
export function useResource<T>(url:string){
  const [version,retry]=useState(0);
  const [state,set]=useState<{key:string,data?:T,error?:string}>({key:""});
  const key=url+"#"+version;
  useEffect(()=>{const ctrl=new AbortController();
    request<T>(url,{signal:ctrl.signal}).then(data=>set({key,data})).catch(e=>{if(!ctrl.signal.aborted)set({key,error:e.message});});
    return ()=>ctrl.abort();
  },[key,url]);
  return {...(state.key===key?state:{}),retry:()=>retry(v=>v+1)};
}
export interface Receipt {block?:string;txid:string;kind:string;bank:string;commitment:string;verified?:boolean;record?:unknown}
export interface Trace {
 bond:{bond_id:string;bank_id:string;actual_spread_bp:number;reading_age_minutes:number|null;carbon_imputed:boolean};
 device:{device_id:string};model:{model_hash:string;round:number};inputs:Record<string,number>;
 reading:{crypto_check:{signature_valid:boolean;digest_valid:boolean;computed_sha256?:string};envelope:{payload:{time_utc:string};signature:string}|null};
 explanation:{predicted_bp:number;base_value_bp:number;background_size:number;contributions:{feature:string;label:string;shap_bp:number;input_value:number}[]};
 ledger_receipts:{phase6_round100_receipt:Receipt|null}
}
export interface Metric {model:string;features:string;rmse_bp:number;mae_bp:number;mape_pct:number}
export interface Comparison {phase6:(Metric&{noisy_banks:number;policy:string;ledger:boolean;noisy_rejected:number})[];phase3_by_effect:Record<string,Record<string,Metric[]>>}
