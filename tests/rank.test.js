const test = require("node:test"), assert = require("node:assert");
const { rankCommands } = require("../rank.js");
const names = (q, r) => rankCommands(q, [["Refresh preview"], ["Format document"], ["Find in current file"]], r).map(c => c[0]);
test("word starts win", () => assert.equal(names("fd")[0], "Format document"));
test("non-matches drop", () => assert.deepEqual(names("zz"), []));
test("recent first", () => assert.equal(names("", ["Find in current file"])[0], "Find in current file"));
