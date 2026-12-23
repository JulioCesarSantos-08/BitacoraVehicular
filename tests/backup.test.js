"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {slot,runBackup} = require("../api/backup");
const handler = require("../api/media");
test("respaldo cada diez días, incluso al cruzar mes y año", () => {
  assert.deepEqual(slot("2026-12-25",Date.parse("2027-01-04T13:00:00Z")), {id:"2027-01-04",nextAt:"2027-01-14T00:00:00.000Z"});
  assert.equal(slot("2027-01-04",Date.parse("2027-01-03T13:00:00Z")),null);
  assert.throws(() => slot("2026-02-30"));
});
test("el respaldo no altera registros originales y una repetición no lo sobrescribe", async () => {
  const database = {visionfundPersonal:{schemaVersion:2,migrationDone:true,fuel:{one:{costCents:100}},maintenance:{},settings:{}},"visionfundCompanion/photos":{photo:{url:"https://example.invalid/photo"}}};
  const original = structuredClone(database.visionfundPersonal), writes = [];
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname.slice(1,-5);
    if (options.method === "PUT") {writes.push(path);database[path] = JSON.parse(options.body);}
    return new Response(JSON.stringify(database[path] || null),{headers:{etag:'"test"'}});
  };
  const params = {base:"https://test.invalid",start:"2026-12-12",now:Date.parse("2026-12-12T13:00:00Z"),fetcher};
  await runBackup(params); await runBackup(params);
  assert.deepEqual(database.visionfundPersonal,original);
  assert.equal(writes.filter(p => p.includes("snapshots")).length,1);
  assert.equal(database["visionfundCompanion/snapshots/2026-12-12"].photos.photo.url,"https://example.invalid/photo");
  assert.ok(writes.every(p => p.startsWith("visionfundCompanion/")));
});
test("no crea respaldos vacíos si falta la bitácora", async () => {
  await assert.rejects(runBackup({base:"https://test.invalid",start:"2026-12-12",now:Date.parse("2026-12-12T13:00:00Z"),fetcher:async () => new Response("null",{headers:{etag:'"x"'}})}),/bitácora válida/);
});
test("la API de IA rechaza llamadas sin clave sin consultar al proveedor", async () => {
  const response = {setHeader(){},status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
  const old=process.env.APP_ACCESS_KEY;process.env.APP_ACCESS_KEY="test-access";
  await handler({method:"POST",headers:{},body:{action:"invoice"}},response);
  assert.equal(response.code,401);
  if(old === undefined) delete process.env.APP_ACCESS_KEY; else process.env.APP_ACCESS_KEY=old;
});
test("el HTML contiene todos los elementos que requiere el arranque de la app", () => {
  const fs=require("node:fs"),path=require("node:path");
  const html=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
  const js=fs.readFileSync(path.join(__dirname,"../js/app.js"),"utf8");
  const ids=[...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]);
  assert.equal(new Set(ids).size,ids.length,"No debe haber IDs repetidos");
  for(const [,id] of js.matchAll(/\$\("([a-z-]+)"\)/g)) assert.ok(ids.includes(id),"Falta " + id);
  for(const id of ["history-fuel-panel","history-maintenance-panel","panel-history"]) assert.ok(ids.includes(id));
});
