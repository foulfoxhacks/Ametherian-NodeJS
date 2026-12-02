import test from "node:test";import assert from "node:assert/strict";import * as api from "../src/index.js";test("module exports",()=>assert.ok(Object.keys(api).length));
