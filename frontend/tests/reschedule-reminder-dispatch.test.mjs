import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../supabase/functions/client-web-push/index.ts',import.meta.url),'utf8');
const tree=ts.createSourceFile('index.ts',source,99,true,ts.ScriptKind.TS);
const declaration=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='dispatch');
const javascript=ts.transpile(declaration.getText(tree));
test('actual dispatch deduplicates an occurrence, sends after rescheduling and preserves original delivery evidence',async()=>{
    const rows=new Map(),dedupeKeys=[],pushes=[];
    const appointment={id:'test-appointment',client_id:'test-client',service_name:'Gel',appointment_at:'2099-01-02T16:00:00Z'};
    const admin={async rpc(name,args){
        if(name==='get_client_push_due_appointments')return{data:[appointment],error:null};
        if(name==='create_client_notification'){dedupeKeys.push(args.p_dedupe_key);return{data:null,error:null};}
        throw Error(name);
    },from(name){
        if(name==='client_push_subscriptions')return{select(){return{async eq(){return{data:[{id:'sub',endpoint:'https://push.invalid/test',p256dh:'test',auth_key:'test'}]};}};},update(){return{async eq(){return{error:null};}};}};
        assert.equal(name,'client_push_reminders');
        return{upsert(value,options){assert.equal(options.onConflict,'appointment_id,reminder_type,appointment_at');return{select(){return{async maybeSingle(){const key=`${value.appointment_id}:${value.appointment_at}`;if(rows.has(key))return{data:null,error:null};const row={...value,id:key,status:'pending'};rows.set(key,row);return{data:row,error:null};}};}};},update(value){return{async eq(_,id){Object.assign(rows.get(id),value);return{error:null};}};}};
    }};
    const json=(body,status)=>({body,status});
    const dispatch=new Function('admin','webpush','json',javascript+';return dispatch;')(admin,{async sendNotification(...args){pushes.push(args);}},json);
    await dispatch({});await dispatch({});
    assert.equal(pushes.length,1);
    appointment.appointment_at='2099-01-03T16:00:00Z';
    await dispatch({});await dispatch({});
    assert.equal(pushes.length,2);
    assert.equal(rows.size,2);
    assert.equal(new Set(dedupeKeys).size,2);
    assert([...rows.values()].every(row=>row.status==='processed'));
});
