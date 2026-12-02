import test from "node:test"; import assert from "node:assert/strict"; import {createTranslator} from "../src/index.js";
test("resolves locale and default fallback",()=>{const t=createTranslator({en:{hello:"Hello {name}",bye:"Bye"},fr:{hello:"Bonjour {name}"}});assert.equal(t.t("hello",{name:"Sam"},"fr"),"Bonjour Sam");assert.equal(t.t("bye",{},"fr"),"Bye");});
test("missing keys return key and has reports presence",()=>{const t=createTranslator({en:{ok:"OK"}});assert.equal(t.t("missing"),"missing");assert.equal(t.has("ok"),true);assert.equal(t.has("missing"),false);});
test("does not interpolate inherited properties",()=>{const t=createTranslator({en:{x:"{constructor}-{name}"}});assert.equal(t.t("x",{}),"{constructor}-{name}");});
test("preserves unresolved placeholders",()=>{const t=createTranslator({en:{x:"Hi {name}"}});assert.equal(t.t("x"),"Hi {name}");});
test("isolates catalogs from caller mutation",()=>{const catalog={en:{greeting:"hello"}};const t=createTranslator(catalog);catalog.en.greeting="changed";catalog.en.extra="added";assert.equal(t.t("greeting"),"hello");assert.equal(t.has("extra"),false);});
test("rejects malformed locale maps",()=>{assert.throws(()=>createTranslator(null),/locale map/);assert.throws(()=>createTranslator({en:[]}),/message map/);});
test("does not resolve inherited catalog properties",()=>{const inherited=Object.create({secret:"no"});inherited.public="yes";const t=createTranslator({en:inherited});assert.equal(t.has("secret"),false);assert.equal(t.t("secret"),"secret");});
