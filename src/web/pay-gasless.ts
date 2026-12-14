import { definePins, POLYGON_TOKENS, buildSubmitTransferBody, transferDigestFromAuthHash, type TransferVersion } from '@nimiq/gasless-sdk/core';
import { RelayClient } from '@nimiq/gasless-sdk/relay';
import { prepareTransfer, signPrepared, confirmOnChain } from '@nimiq/gasless-sdk/viem';
import { createClient, createWalletClient, custom, http, type Address, type Hex } from 'viem';
import { ASSETS, NETWORKS, balance, same, type Asset, type Provider } from './pay-core';

// Nimiq Pay src/lib/polygon/config.ts. Never accept deployment addresses from the relay.
export const pins = definePins({chainId:137, transfer:'0x7d049246587AB0f61C89482514e13cCE31AF89b3',
  relays:['0xc897f4060C77A0D5854346C64fC60FaC0f98D1bf'], tokens:POLYGON_TOKENS, deployBlock:98_752_478});
const relay = new RelayClient('https://nim-gasless-relayer.up.railway.app',{pins,
  fetch:(url,init)=>fetch(url,{...init,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})});
const client = createClient({transport:http(NETWORKS.polygon.rpc,{retryCount:0,timeout:10000})});
const maxAcceptableFee=500_000n;
export const eligible=(asset:Asset)=>asset.network==='polygon' && asset.decimals===6 &&
  Object.values(POLYGON_TOKENS).some(t=>t.symbol===asset.symbol && same(t.address,asset.address));
export const paymentLock='harbor.manual-send.pending.v2';
const key=(from:string)=>`harbor.pay.137.v1:${from.toLowerCase()}`;
export type Pending=TransferVersion & {id:Hex};
type Journal={revision:string;minNonce:string;pending?:Pending};
export function journal(from:string):Journal {
  try {
    const raw=localStorage.getItem(key(from));
    if(raw===null)return {revision:'',minNonce:'0'};
    const j:Journal=JSON.parse(raw), p=j.pending;
    if(!j.revision || !/^\d+$/.test(j.minNonce) || (p && (!same(p.request.from,from) ||
      p.id!==transferDigestFromAuthHash(137,pins.transfer.address,p.request,p.authHash))))throw Error();
    return j;
  }catch{throw Error('Cannot verify saved payment status. Check your wallet before continuing.');}
}
function save(from:string,value:Journal){
  const data=JSON.stringify(value);
  localStorage.setItem(key(from),data);
  if(localStorage.getItem(key(from))!==data)throw Error('Payment storage unavailable.');
}
export function assertReady(from:string,revision:string){
  const j=journal(from);
  if(j.pending || revision!==j.revision)throw Error('Payment status changed. Review again to check the previous transfer.');
  return j;
}
export function previous(p:Pending){
  const {token,from,to,amount}=p.request;
  const asset=ASSETS.find(a=>eligible(a)&&same(a.address,token));
  if(!asset)throw Error('Unknown pending payment. Check your wallet.');
  return {asset,from,to,units:BigInt(amount),pending:p,hash:''};
}
export async function quote(asset:Asset){
  if(!eligible(asset))throw Error('Unsupported asset');
  return relay.fee({token:asset.address as Address,authMode:'permit',maxAcceptableFee});
}
export type Quote=Pick<Awaited<ReturnType<typeof quote>>,'token'|'fee'|'relay'|'expiresAt'|'quoteId'>;
export async function sendGasless(d:{asset:Asset;from:string;to:string;units:bigint;revision:string;quote:Quote},provider:Provider,check:()=>Promise<void>){
  const {asset,from,to,units,revision,quote:q}=d;
  const fee=BigInt(q.fee);
  const guard=async()=>{
    await check();
    const state=assertReady(from,revision);
    if(Date.now()>=q.expiresAt*1000 || !eligible(asset) || !same(q.token,asset.address) || fee>maxAcceptableFee)throw Error('Review again');
    return state;
  };
  const state=await guard();
  const prepared=await prepareTransfer(client,pins,{from:from as Address,to:to as Address,token:q.token,
    amount:units,fee,relay:q.relay,authMode:'permit',maxAcceptableFee:fee,minNonce:BigInt(state.minNonce)});
  if(await balance(asset,from)<units+fee)throw Error('Insufficient funds');
  const signer=createWalletClient({account:from as Address,transport:custom({async request({method,params}){
    if(method!=='eth_signTypedData_v4'||!Array.isArray(params)||!same(params[0],from))throw Error('Unexpected request');
    await guard();
    return provider.request({method,params});
  }},{retryCount:0})});
  const signed=await signPrepared(signer,prepared,pins,{allowMetaTxApprove:false,maxAcceptableFee:fee});
  const body=buildSubmitTransferBody({request:signed.request,signature:signed.signature,authorization:signed.authorization,quoteId:q.quoteId});
  await guard();
  // Write before exposing either signature. Never store the signed payload, even on timeout.
  const pending:Pending={request:signed.request,authHash:signed.authHash,id:signed.id};
  save(from,{...state,revision:signed.id,pending});
  try{await relay.submitTransfer(body);}catch{/* Only the chain can resolve this intent. */}
  return previous(pending);
}
export async function resolvePayment(p:Pending){
  const hint=await relay.getRequest(p.id).catch(()=>null);
  const result=await confirmOnChain(client,pins,{...p,versions:[p]},{blockTag:'finalized',...(hint?.txHash?{txHash:hint.txHash}:{})});
  if(result.status==='executed'&&result.txHash)return {state:'confirmed' as const,hash:result.txHash};
  if(result.status==='expired')return {state:'expired' as const,hash:''};
  if(result.status==='nonce_consumed'||result.status==='other_payment_executed')return {state:'superseded' as const,hash:''};
  return {state:'pending' as const,hash:''};
}
// Keep the receipt across reloads until the user explicitly acknowledges a final result.
export async function acknowledge(p:Pending){
  await navigator.locks.request(paymentLock,async()=>{
    const from=p.request.from,j=journal(from);
    if(j.pending?.id!==p.id)return;
    const result=await resolvePayment(p);
    if(result.state==='pending')throw Error('Not finalized');
    save(from,{revision:crypto.randomUUID(),minNonce:String(BigInt(p.request.nonce)+(result.state==='expired'?0n:1n))});
  });
}
