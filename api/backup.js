"use strict";

const {createSign, timingSafeEqual} = require("node:crypto");
const INTERVAL = 10 * 86400000;
function slot(start, now = Date.now()) {
  const anchor = Date.parse(start + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "") || !Number.isFinite(anchor) || new Date(anchor).toISOString().slice(0,10) !== start) throw new Error("Configura BACKUP_START_DATE como AAAA-MM-DD.");
  if (now < anchor) return null;
  const due = anchor + Math.floor((now - anchor) / INTERVAL) * INTERVAL;
  return {id:new Date(due).toISOString().slice(0,10), nextAt:new Date(due + INTERVAL).toISOString()};
}
async function serviceToken() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return null;
  const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now()/1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = encode({alg:"RS256",typ:"JWT"}) + "." + encode({iss:account.client_email,scope:"https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now + 3600});
  const signature = createSign("RSA-SHA256").update(input).sign(account.private_key,"base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:input + "." + signature}),signal:AbortSignal.timeout(15000)});
  const body = await response.json();
  if (!response.ok || !body.access_token) throw new Error("No se pudo autorizar el respaldo de Firebase.");
  return body.access_token;
}
async function runBackup({base, token, start, now = Date.now(), fetcher = fetch}) {
  const period = slot(start, now);
  if (!period) return {scheduled:true};
  async function db(path, options = {}) {
    const response = await fetcher(`${base}/${path}.json`, {...options,headers:{...(token ? {Authorization:"Bearer " + token} : {}),...options.headers},signal:AbortSignal.timeout(20000)});
    if (!response.ok && response.status !== 412) throw new Error("Firebase rechazó el respaldo. Verifica la configuración del servidor.");
    return {response, data:await response.json()};
  }
  const target = "visionfundCompanion/snapshots/" + period.id;
  let existing = await db(target, {headers:{"X-Firebase-ETag":"true"}});
  if (!existing.data) {
    const vehicle = (await db("visionfundPersonal")).data;
    if (!vehicle || vehicle.schemaVersion !== 2 || !vehicle.migrationDone) throw new Error("No se encontró una bitácora válida para respaldar.");
    const photos = (await db("visionfundCompanion/photos")).data || {};
    const payload = {createdAt:new Date(now).toISOString(),nextAt:period.nextAt,vehicle,photos};
    const etag = existing.response.headers.get("etag");
    if (!etag) throw new Error("No se recibió la versión del respaldo.");
    const saved = await db(target, {method:"PUT",headers:{"Content-Type":"application/json","If-Match":etag},body:JSON.stringify(payload)});
    existing = saved.response.status === 412 ? await db(target) : {data:payload};
  }
  if (!existing.data?.createdAt) throw new Error("No se confirmó el respaldo.");
  await db("visionfundCompanion/backups/" + period.id, {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({createdAt:existing.data.createdAt,nextAt:period.nextAt})});
  return {saved:true,id:period.id,nextAt:period.nextAt};
}
module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control","no-store");
  const secret = process.env.CRON_SECRET;
  const actual = Buffer.from(request.headers.authorization || ""), expected = Buffer.from("Bearer " + secret);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual,expected)) return response.status(401).json({error:"No autorizado."});
  if (request.method !== "GET") return response.status(405).json({error:"Método no permitido."});
  try {
    const result = await runBackup({base:(process.env.FIREBASE_DATABASE_URL || "https://lavanderia-nueva-default-rtdb.firebaseio.com").replace(/\/$/,""),token:await serviceToken(),start:process.env.BACKUP_START_DATE});
    return response.status(200).json(result);
  } catch (error) { return response.status(503).json({error:error.message}); }
};
module.exports.slot = slot;
module.exports.runBackup = runBackup;
