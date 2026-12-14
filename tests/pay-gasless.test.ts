import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import * as viem from 'viem';
import {POLYGON_TOKENS,hashDomain} from '@nimiq/gasless-sdk/core';
import {ASSETS,same} from '../src/web/pay-core';
import type {Quote} from '../src/web/pay-gasless';

// No network, keys or spending signatures. Only recovery, RPC and relay boundaries are synthetic.
const from='0x1111111111111111111111111111111111111111',to='0x2222222222222222222222222222222222222222';
const relay='0xc897f4060C77A0D5854346C64fC60FaC0f98D1bf';
const inert='0x'+'11'.repeat(64)+'1b';
let stored='',posts=0,savedBeforePost=false;
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>stored||null,setItem:(_:string,s:string)=>{stored=s;}}});
globalThis.fetch=async (url,init)=>{
  assert.equal(String(url).replace(/\/$/,''),'https://polygon.drpc.org');
  const {id,method,params}=JSON.parse(String(init?.body));
  assert.ok(['eth_chainId','eth_call','eth_getCode'].includes(method));
  let result=method==='eth_chainId'?'0x89':method==='eth_getCode'?'0x':viem.toHex(0n,{size:32});
  if(method==='eth_call'){
    const {data,to}=params[0];
    if(data.startsWith('0x70a08231'))result=viem.toHex(5000000n,{size:32});
    if(data.startsWith('0x3644e515'))result=hashDomain(Object.values(POLYGON_TOKENS).find(t=>same(t.address,to))!.domain);
  }
  return Response.json({jsonrpc:'2.0',id,result});
};
mock.module('viem',{namedExports:{...viem,recoverTypedDataAddress:async()=>from}});
mock.module('@nimiq/gasless-sdk/relay',{namedExports:{RelayClient:class{
  async submitTransfer(){posts++;savedBeforePost=!!JSON.parse(stored).pending;throw Error('timeout');}
}}});
const pay=await import('../src/web/pay-gasless');
test('only exact Polygon stablecoins qualify',()=>{
  assert.deepEqual(ASSETS.filter(pay.eligible).map(a=>a.key),['USDT','USDC']);
});
for(const asset of ASSETS.filter(pay.eligible))test(`${asset.symbol}: bounded permit, timeout, reload and POL interlock`,async()=>{
  stored='';posts=0;savedBeforePost=false;
  const quote={token:asset.address,fee:'10000',relay,expiresAt:Math.floor(Date.now()/1000)+100,quoteId:'fixture'} as Quote;
  const d={asset,from,to,units:1000000n,revision:'',quote};
  const calls=[] as {message:Record<string,string>;primaryType:string}[];
  const provider={async request({method,params}:{method:string;params?:unknown[]}){
    assert.equal(method,'eth_signTypedData_v4');calls.push(JSON.parse(String(params?.[1])));return inert;
  }};
  const check=async()=>{};
  await assert.rejects(pay.sendGasless({...d,quote:{...quote,expiresAt:1}},provider,check));
  await assert.rejects(pay.sendGasless({...d,quote:{...quote,fee:'500001'}},provider,check));
  assert.equal(calls.length,0);
  await pay.sendGasless(d,provider,check);
  assert.equal(calls.length,2);assert.equal(calls[0]!.primaryType,'Permit');
  assert.equal(String(calls[0]!.message.value),'1010000');assert.ok(same(calls[0]!.message.spender,pay.pins.transfer.address));
  assert.ok(same(calls[1]!.message.to,to));assert.equal(String(calls[1]!.message.amount),'1000000');
  assert.equal(posts,1);assert.ok(savedBeforePost);assert.doesNotMatch(stored,/signature|authorization/i);
  const pending=pay.journal(from).pending!;assert.equal(pay.previous(pending).asset.key,asset.key);
  assert.throws(()=>pay.assertReady(from,''));await assert.rejects(pay.sendGasless(d,provider,check));assert.equal(posts,1);
  stored='invalid';assert.throws(()=>pay.journal(from));
});
