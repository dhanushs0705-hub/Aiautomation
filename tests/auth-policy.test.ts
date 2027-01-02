import test from "node:test";
import assert from "node:assert/strict";
import {safeNextPath, configuredAppOrigin, isCrossSiteMutation, hasVerifiedGoogleIdentity, PUBLIC_API_PATHS} from "../src/lib/auth-policy";
import {parseLocale,translate,LOCALES} from "../src/lib/i18n";

test("redirects only to a safe same-origin path",()=>{
  assert.equal(safeNextPath("/inventory?q=1#items"),"/inventory?q=1#items");
  for(const target of ["https://evil.test","//evil.test","/\\evil.test","/%2f%2fevil.test","/%5cevil.test","/\n/evil.test","/%zz","/%2e%2e//evil.test",null]) assert.equal(safeNextPath(target),"/upload");
});
test("configured app origin rejects arbitrary host, credentials and non-local HTTP",()=>{
  assert.equal(configuredAppOrigin("https://shop.test"),"https://shop.test");
  assert.equal(configuredAppOrigin(undefined,"http://localhost:3000"),"http://localhost:3000");
  for(const origin of ["http://shop.test","https://user@shop.test","https://shop.test/path","https://shop.test?q=1","not a URL",undefined]) assert.equal(configuredAppOrigin(origin),null);
});
test("cross-site mutations rejected; same-origin and safe methods allowed",()=>{
  const origin="https://shop.test";
  assert.equal(isCrossSiteMutation("POST","https://hostile.test","cross-site",origin),true);
  assert.equal(isCrossSiteMutation("PATCH",null,"cross-site",origin),true);
  assert.equal(isCrossSiteMutation("DELETE","null",null,origin),true);
  assert.equal(isCrossSiteMutation("POST",origin,"same-origin",origin),false);
  assert.equal(isCrossSiteMutation("GET","https://hostile.test","cross-site",origin),false);
});
test("owner eligibility requires confirmed matching Google identity",()=>{
  const user={email:"owner@shop.test",email_confirmed_at:"2027-01-01",identities:[{provider:"google",identity_data:{email:"owner@shop.test",email_verified:true}}]};
  assert.equal(hasVerifiedGoogleIdentity(user),true);
  assert.equal(hasVerifiedGoogleIdentity({...user,email_confirmed_at:undefined}),false);
  assert.equal(hasVerifiedGoogleIdentity({...user,identities:[{provider:"email",identity_data:{email_verified:true,email:user.email}}]}),false);
  assert.equal(hasVerifiedGoogleIdentity({...user,email:"other@shop.test"}),false);
});
test("public endpoints are precise and locales have valid fallbacks",()=>{
  assert.equal(PUBLIC_API_PATHS.has("/api/auth/username-login-extra"),false);
  assert.equal(parseLocale("fr"),"en");
  for(const locale of LOCALES) assert.ok(translate(locale,"loginTitle"));
  assert.notEqual(translate("kn","inventory"),translate("en","inventory"));
  assert.notEqual(translate("hi","ledger"),translate("en","ledger"));
});
import {createRecoveryProof,verifyRecoveryProof} from "../src/lib/supabase/recovery-proof";
test("recovery proof is signed, short-lived, and bound to user and session",()=>{
  const now=1000000, key="test-secret";
  const proof=createRecoveryProof("user-a","session-a",key,now);
  assert.equal(verifyRecoveryProof(proof,"user-a","session-a",key,now),true);
  assert.equal(verifyRecoveryProof(proof,"user-b","session-a",key,now),false);
  assert.equal(verifyRecoveryProof(proof,"user-a","session-b",key,now),false);
  assert.equal(verifyRecoveryProof(proof,"user-a","session-a",key,now+600_000),false);
  assert.equal(verifyRecoveryProof(proof+"x","user-a","session-a",key,now),false);
});
