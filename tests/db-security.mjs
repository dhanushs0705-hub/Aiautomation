import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const dir=process.argv[2] ?? "supabase/migrations";
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users(id uuid primary key,email text,raw_app_meta_data jsonb default '{}',raw_user_meta_data jsonb default '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name,'/') $$;
CREATE DOMAIN vector AS real[];
CREATE FUNCTION fake_vector_distance(vector,vector) RETURNS float LANGUAGE sql IMMUTABLE AS $$ SELECT 0.1::float $$;
CREATE OPERATOR <=> (LEFTARG=vector, RIGHTARG=vector, FUNCTION=fake_vector_distance);
GRANT USAGE ON SCHEMA auth,storage,public TO anon,authenticated,service_role;
`);
for(const file of fs.readdirSync(dir).filter(x=>/^000[1-8]/.test(x)).sort()){
 let s=fs.readFileSync(dir+"/"+file,"utf8").replace(/CREATE EXTENSION IF NOT EXISTS "(?:pgcrypto|vector)";/g,"").replace(/vector\(1536\)/g,"vector").replace(/CREATE INDEX IF NOT EXISTS idx_invoices_embedding_hnsw[\s\S]*?;/,"");
 try {await db.exec(s); console.log("applied",file)} catch(e){console.error("FAILED",file,e.message);throw e;}
}
await db.exec("GRANT ALL ON ALL TABLES IN SCHEMA public,storage TO anon,authenticated,service_role; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon,authenticated,service_role;");
let migration=fs.readFileSync(dir+"/20270102000000_security_hardening.sql","utf8"); 
try{await db.exec(migration); console.log("applied security hardening");}catch(e){console.error("FAILED NEW",e.message);throw e;}
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222",c="33333333-3333-4333-8333-333333333333";
const locA="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",locB="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",prodA="aaaa0000-aaaa-4aaa-8aaa-aaaaaaaaaaaa",prodB="bbbb0000-bbbb-4bbb-8bbb-bbbbbbbbbbbb",varA="aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",varB="bbbb1111-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
await db.exec(`INSERT INTO auth.users(id,email) VALUES ('${a}','a@example.test'),('${b}','b@example.test'),('${c}','c@example.test');
UPDATE profiles SET username=CASE id WHEN '${a}' THEN 'shop-a' WHEN '${b}' THEN 'shop-b' ELSE 'shop-c' END,onboarding_completed=true;
UPDATE profiles SET is_allowed=false WHERE id='${c}';
INSERT INTO inv_locations(id,user_id,code,name) VALUES ('${locA}','${a}','A1','Shop A'),('${locB}','${b}','B1','Shop B');
INSERT INTO inv_products(id,user_id,name) VALUES ('${prodA}','${a}','Product A'),('${prodB}','${b}','Product B');
INSERT INTO inv_variants(id,user_id,product_id,sku,name) VALUES ('${varA}','${a}','${prodA}','A','A'),('${varB}','${b}','${prodB}','B','B');
INSERT INTO inv_levels(user_id,variant_id,location_id,physical_qty,reserved_qty) VALUES ('${a}','${varA}','${locA}',10,0),('${b}','${varB}','${locB}',10,0);
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${a}',false);`);
let denied=0;
for (const [name,sql] of [
 ["owner telemetry","SELECT * FROM get_owner_user_metrics()"],
 ["role elevation",`UPDATE profiles SET role='owner' WHERE id='${a}'`],
 ["quota tampering",`UPDATE profiles SET credits_remaining=999 WHERE id='${a}'`],
 ["spoof account",`SELECT inv_adjust_stock('${b}','${varB}','${locB}','ADJUSTMENT',1,'test')`],
 ["cross-account variant",`SELECT inv_adjust_stock('${a}','${varB}','${locB}','ADJUSTMENT',1,'test')`],
 ["cross-account reference",`INSERT INTO inv_levels(user_id,variant_id,location_id,physical_qty) VALUES ('${a}','${varB}','${locA}',0)`],
 ["direct stock mutation",`UPDATE inv_levels SET physical_qty=999 WHERE user_id='${a}'`],
 ["forged movements",`INSERT INTO inv_movements(user_id,variant_id,location_id,type,quantity_delta,reference_type,reference_id) VALUES ('${a}','${varA}','${locA}','ADJUSTMENT',10,'TEST','FAKE')`],
 ["negative sale qty",`SELECT inv_create_sales_order('${a}','${locA}','Customer','', '[{"variant_id":"${varA}","quantity":-2}]'::jsonb)`]
]) {await assert.rejects(()=>db.exec(sql),name); console.log("PASS deny",name);denied++;}
let rows=await db.query("SELECT user_id FROM inv_levels");assert.equal(rows.rows.length,1);assert.equal(rows.rows[0].user_id,a);console.log("PASS account isolation");
let r=await db.query(`SELECT inv_create_sales_order('${a}','${locA}','Customer','', '[{"variant_id":"${varA}","quantity":3}]'::jsonb) as id`);let id=r.rows[0].id;
r=await db.query("SELECT physical_qty,reserved_qty FROM inv_levels");assert.deepEqual(r.rows[0],{physical_qty:10,reserved_qty:3});
await db.exec(`SELECT inv_confirm_sales_order('${a}','${id}'); SELECT inv_confirm_sales_order('${a}','${id}');`);
r=await db.query("SELECT physical_qty,reserved_qty FROM inv_levels");assert.deepEqual(r.rows[0],{physical_qty:7,reserved_qty:0});r=await db.query("SELECT count(*)::int AS n FROM inv_movements");assert.equal(r.rows[0].n,1);console.log("PASS reserve 3, confirm/retry once");
await db.exec(`SELECT set_config('request.jwt.claim.sub','${c}',false)`);
await assert.rejects(()=>db.exec(`SELECT inv_adjust_stock('${c}','${varA}','${locA}','ADJUSTMENT',1,'test')`)); console.log("PASS suspended account blocked");
await db.exec(`SELECT set_config('request.jwt.claim.sub','${a}',false);`);
await assert.rejects(()=>db.exec(`UPDATE inv_sales_orders SET status='PENDING' WHERE id='${id}'`)); console.log("PASS direct state bypass blocked");
const party="aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa", entry="aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
await db.exec(`INSERT INTO ledger_parties(id,user_id,name) VALUES ('${party}','${a}','Test party');
INSERT INTO ledger_entries(id,user_id,party_id,direction,amount_paise) VALUES ('${entry}','${a}','${party}','you_gave',10000);
SELECT update_ledger_entry('${entry}','{"amount_paise":15000}','Correction');`);
r=await db.query(`SELECT amount_paise::int AS amount FROM ledger_entries WHERE id='${entry}'`);assert.equal(r.rows[0].amount,15000);
r=await db.query(`SELECT action,reason FROM ledger_entry_audits WHERE entry_id='${entry}'`);assert.deepEqual(r.rows,[{action:"edited",reason:"Correction"}]);
await assert.rejects(()=>db.exec(`UPDATE ledger_entries SET amount_paise=10 WHERE id='${entry}'`));
await assert.rejects(()=>db.exec(`DELETE FROM ledger_entry_audits WHERE entry_id='${entry}'`));
console.log("PASS atomic ledger audit and direct tampering denied");
await assert.rejects(()=>db.exec("SELECT consume_auth_attempt('login',repeat('a',64))"));
await db.exec("RESET ROLE; SET ROLE service_role;");
for(let i=0;i<9;i++){const attempt=await db.query("select consume_auth_attempt('login',repeat('a',64)) AS allowed"); assert.equal(attempt.rows[0].allowed, i<8);}
for(let i=0;i<4;i++){const attempt=await db.query("select consume_auth_attempt('reset',repeat('a',64)) AS allowed"); assert.equal(attempt.rows[0].allowed, i<3);}
console.log("PASS durable login/reset limits and service-only RPC");
console.log(`Passed ${denied+6} database authorization/inventory checks (PGlite; auth/storage stubs, vector distance stub).`);
await db.close();
