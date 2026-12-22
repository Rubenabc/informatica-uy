(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AguinaldoCalculo = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
  /* BPC por año (decreto): es el único lugar donde está; actualizarla en enero. */
  var BPC = {2025: 6576, 2026: 6864};

  function parseMoney(value) {
    value = String(value == null ? "" : value).replace(/[$\s]/g, "");
    if (!value) return 0;
    if (value.indexOf(",") >= 0) value = value.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, "");
    var number = parseFloat(value);
    return isFinite(number) && number > 0 ? number : 0;
  }

  function clamp(value, minimum, maximum) {
    value = parseInt(value, 10);
    if (!isFinite(value)) return minimum;
    return Math.max(minimum, Math.min(maximum, value));
  }

  function semesterMonths(period, year, rubro) {
    var startMonth;
    if (period === "dic") startMonth = rubro === "construccion" ? 4 : 5;
    else startMonth = rubro === "construccion" ? 10 : 11;
    var startYear = period === "jun" ? year - 1 : year;

    var months = [];
    for (var index = 0; index < 6; index++) {
      var absolute = startMonth + index;
      var month = absolute % 12;
      var monthYear = startYear + Math.floor(absolute / 12);
      months.push({month: month, year: monthYear, name: MESES[month]});
    }
    return months;
  }

  function calculate(options) {
    var rubro = options.rubro || "privado";
    var monthly = Array.isArray(options.monthly) ? options.monthly : [];
    var salaries = 0;
    var paidMonths = 0;
    monthly.forEach(function (value) {
      var amount = parseMoney(value);
      if (amount > 0) {
        salaries += amount;
        paidMonths++;
      }
    });

    var extras = parseMoney(options.extras);
    var ruralFictos = rubro === "rural" ? parseMoney(options.ruralFictos) : 0;
    var fictos = ruralFictos * paidMonths;
    var total = salaries + extras + fictos;
    var aguinaldo = total / 12;
    var prima = 0;
    if (rubro === "domestico") {
      var faltas = clamp(options.faltas, 0, 6);
      prima = aguinaldo / 4 * (6 - faltas) / 6;
    }
    var nominal = aguinaldo + prima;

    var liquid = null;
    if (rubro !== "construccion") {
      var year = options.year || 2026;
      var bpc = BPC[year] || BPC[2026];
      var promedio = paidMonths ? (salaries + extras) / paidMonths : 0;
      var alta = promedio > 2.5 * bpc;
      var hijos = !!options.hijos;
      var conyuge = !!options.conyuge;
      var fonasa = alta ? (conyuge ? (hijos ? 8 : 6.5) : (hijos ? 6 : 4.5)) : (conyuge ? 5 : 3);
      var jubilacion = nominal * 0.15;
      var fonasaAmount = nominal * fonasa / 100;
      var frl = nominal * 0.001;
      liquid = nominal - jubilacion - fonasaAmount - frl;
    }

    return {
      salaries: salaries,
      paidMonths: paidMonths,
      extras: extras,
      fictos: fictos,
      total: total,
      aguinaldo: aguinaldo,
      prima: prima,
      nominal: nominal,
      liquid: liquid,
      fonasa: rubro === "construccion" ? null : (function () {
        var year = options.year || 2026;
        var bpc = BPC[year] || BPC[2026];
        var promedio = paidMonths ? (salaries + extras) / paidMonths : 0;
        var alta = promedio > 2.5 * bpc;
        var hijos = !!options.hijos;
        var conyuge = !!options.conyuge;
        return alta ? (conyuge ? (hijos ? 8 : 6.5) : (hijos ? 6 : 4.5)) : (conyuge ? 5 : 3);
      }())
    };
  }

  return {
    MESES: MESES,
    parseMoney: parseMoney,
    semesterMonths: semesterMonths,
    calculate: calculate
  };
}));
