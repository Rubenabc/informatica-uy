"use strict";

var assert = require("node:assert/strict");
var calculo = require("../aguinaldo/calculo.js");

var tests = [];
function test(name, fn) {
  tests.push({name: name, fn: fn});
}

test("privado: sueldo fijo de $ 120.000 reparte medio aguinaldo de $ 10.000", function () {
  var result = calculo.calculate({
    rubro: "privado",
    monthly: [20000, 20000, 20000, 20000, 20000, 20000],
    extras: 0,
    year: 2026
  });
  assert.equal(result.nominal, 10000);
});

test("privado: suma partidas y divide entre 12", function () {
  var result = calculo.calculate({
    rubro: "privado",
    monthly: [20000, 20000, 20000, 20000, 20000, 20000],
    extras: 3000,
    year: 2026
  });
  assert.equal(result.aguinaldo, 10250);
});

test("doméstico: prima completa equivale a un cuarto del aguinaldo", function () {
  var result = calculo.calculate({
    rubro: "domestico",
    monthly: [45000, 45000, 45000, 45000, 45000, 45000],
    extras: 0,
    faltas: 0,
    year: 2026
  });
  assert.equal(result.aguinaldo, 22500);
  assert.equal(result.prima, 5625);
  assert.equal(result.nominal, 28125);
});

test("doméstico: dos meses con faltas reducen la prima a cuatro sextos", function () {
  var result = calculo.calculate({
    rubro: "domestico",
    monthly: [45000, 45000, 45000, 45000, 45000, 45000],
    extras: 0,
    faltas: 2,
    year: 2026
  });
  assert.equal(result.prima, 3750);
  assert.equal(result.nominal, 26250);
});

test("rural: suma los fictos por cada mes trabajado", function () {
  var result = calculo.calculate({
    rubro: "rural",
    monthly: [40000, 40000, 40000, 40000, 40000, 40000],
    extras: 0,
    ruralFictos: 10000,
    year: 2026
  });
  assert.equal(result.salaries, 240000);
  assert.equal(result.fictos, 60000);
  assert.equal(result.nominal, 25000);
});

test("construcción: el líquido no se estima porque lo paga el BPS", function () {
  var result = calculo.calculate({
    rubro: "construccion",
    monthly: [50000, 50000, 50000, 50000, 50000, 50000],
    extras: 0,
    year: 2026
  });
  assert.equal(result.nominal, 25000);
  assert.equal(result.liquid, null);
});

test("público: usa el cálculo nominal común", function () {
  var result = calculo.calculate({
    rubro: "publico",
    monthly: [30000, 30000, 30000, 30000, 30000, 30000],
    extras: 0,
    year: 2026
  });
  assert.equal(result.nominal, 15000);
});

test("diciembre: el semestre privado cubre junio a noviembre", function () {
  var months = calculo.semesterMonths("dic", 2026, "privado");
  assert.deepEqual(months.map(function (month) { return month.name; }), [
    "junio", "julio", "agosto", "setiembre", "octubre", "noviembre"
  ]);
});

test("junio: el semestre privado cubre diciembre a mayo", function () {
  var months = calculo.semesterMonths("jun", 2026, "privado");
  assert.deepEqual(months.map(function (month) { return month.name; }), [
    "diciembre", "enero", "febrero", "marzo", "abril", "mayo"
  ]);
  assert.deepEqual(months.map(function (month) { return month.year; }), [
    2025, 2026, 2026, 2026, 2026, 2026
  ]);
});

test("diciembre construcción: el semestre cubre mayo a octubre", function () {
  var months = calculo.semesterMonths("dic", 2026, "construccion");
  assert.deepEqual(months.map(function (month) { return month.name; }), [
    "mayo", "junio", "julio", "agosto", "setiembre", "octubre"
  ]);
});

test("junio construcción: el semestre cubre noviembre a abril", function () {
  var months = calculo.semesterMonths("jun", 2026, "construccion");
  assert.deepEqual(months.map(function (month) { return month.name; }), [
    "noviembre", "diciembre", "enero", "febrero", "marzo", "abril"
  ]);
});

var failed = 0;
tests.forEach(function (item) {
  try {
    item.fn();
    console.log("ok - " + item.name);
  } catch (error) {
    failed++;
    console.error("no - " + item.name);
    console.error(error.stack);
  }
});

if (failed) process.exit(1);
console.log(tests.length + " tests aprobados.");
