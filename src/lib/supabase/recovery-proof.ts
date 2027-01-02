import {createHmac,timingSafeEqual} from "node:crypto";
export const RECOVERY_COOKIE = "negociu-recovery";
export const RECOVERY_TTL_SECONDS = 600;
export function sessionId(accessToken: string | undefined): string | null {
  try {
    const payload = JSON.parse(Buffer.from((accessToken ?? "").split(".")[1],"base64url").toString("utf8"));
    return typeof payload.session_id === "string" && payload.session_id.length < 100 ? payload.session_id : null;
  } catch {return null;}
}
function sign(userId: string, sid: string, expires: number, secret: string) {
  return createHmac("sha256",secret).update(`recovery:${userId}:${sid}:${expires}`).digest("hex");
}
export function createRecoveryProof(userId:string,sid:string,secret:string,now=Date.now()) {
  const expires=Math.floor(now/1000)+RECOVERY_TTL_SECONDS;
  return `${expires}.${sign(userId,sid,expires,secret)}`;
}
export function verifyRecoveryProof(proof:string|undefined,userId:string,sid:string,secret:string,now=Date.now()) {
  if(!proof||!secret||!sid) return false;
  const [expiry,signature,...rest]=proof.split(".");
  if(rest.length||!/^\d{1,12}$/.test(expiry)||!/^\w{64}$/.test(signature??"")) return false;
  const seconds=Math.floor(now/1000), expires=Number(expiry);
  if(expires<=seconds||expires>seconds+RECOVERY_TTL_SECONDS) return false;
  const expected=sign(userId,sid,expires,secret);
  return timingSafeEqual(Buffer.from(signature),Buffer.from(expected));
}
