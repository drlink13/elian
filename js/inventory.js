(function(CB) {
  'use strict';
  function parseFormulaMl(text, fallback = 45) {
    const raw = String(text || '').toLowerCase();
    const ozMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*oz/);
    if (ozMatch) return Math.max(10, Math.round(Number(ozMatch[1].replace(',', '.')) * 30));
    const mlMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*ml/);
    if (mlMatch) return Math.max(5, Math.round(Number(mlMatch[1].replace(',', '.'))));
    const numMatch = raw.match(/(\d+(?:[.,]\d+)?)/);
    if (numMatch) {
      const n = Number(numMatch[1].replace(',', '.'));
      if (n >= 10 && n <= 400) return Math.round(n);
    }
    return fallback;
  }

  function computeScoopsFromAmount(amountText, formula = null) {
    const f = formula;
    const yieldMl = Math.max(10, Number(f?.scoopYieldMl) || 60);
    const raw = String(amountText || '').toLowerCase();
    // Si escribió explícitamente "1 scoop", "2 scoops", "1.5 medidas", etc.
    const scoopMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*(?:scoop|scoops|scup|scups|medida|medidas)/);
    if (scoopMatch) {
      const s = Number(scoopMatch[1].replace(',', '.'));
      if (s > 0) return Math.round(s * 10) / 10;
    }
    // Si escribió volumen en ml o oz, 1 scoop rinde yieldMl (ej. 60 ml):
    // cada uso consume al menos 1 scoop entero (45 ml -> 1 scoop que rinde 60 ml; 120 ml -> 2 scoops)
    const ml = parseFormulaMl(amountText, 0);
    if (ml > 0) {
      return Math.max(1, Math.ceil(ml / yieldMl));
    }
    return 1;
  }
  function isFormulaSchedule(sched) {
    if (!sched) return false;
    if (sched.category === 'feeding') return true;
    return /f[oó]rmula|similac|leche|nan\b|enfamil|mamadera/i.test(String(sched.name || ''));
  }

  function adjust(sup, kind, opts = {}) {
    let result = null;

    if (kind === 'diaper') {
      const targetDiaper = sup.diapers.find((d) => Number(d.openCount || 0) > 0);
      if (targetDiaper) {
        targetDiaper.openCount = Math.max(0, Number(targetDiaper.openCount || 0) - 1);
        result = { changed: true, kind: 'diaper' };
      }
      const targetWipes = sup.wipes.find((w) => Number(w.openCount || 0) > 0);
      if (targetWipes) {
        targetWipes.openCount = Math.max(0, Number(targetWipes.openCount || 0) - 1);
        result = result || { changed: true, kind: 'wipes' };
      }
    } else if (kind === 'formula') {
      const activeF = sup.formulas.find((f) => f.active) || sup.formulas[0];
      if (activeF) {
        const scoopGr = Math.max(0.5, Number(activeF.scoopGrams) || 8.8);
        const scoops =
          opts.scoops != null && Number(opts.scoops) > 0
            ? Number(opts.scoops)
            : computeScoopsFromAmount(opts.amountText, activeF);
        const gramsDelta = Math.round(scoops * scoopGr * 10) / 10;
        const currentGr = Number(activeF.openRemainingGr ?? 0);
        const nextGr = opts.refund
          ? Math.min(Number(activeF.canGrams || 800) * 2, currentGr + gramsDelta)
          : Math.max(0, currentGr - gramsDelta);
        activeF.openRemainingGr = Math.round(nextGr * 10) / 10;
        result = {
          changed: true,
          kind: 'formula',
          brand: activeF.brand,
          formulaId: activeF.id || null,
          grams: Math.abs(Math.round((activeF.openRemainingGr - currentGr) * 10) / 10),
          remainingGr: activeF.openRemainingGr,
          refunded: Boolean(opts.refund),
        };
      }
    }

    return result;
  }
  function restore(supplies, movement) {
    const matches = (supplies.formulas || []).filter(f =>
      movement.formulaId ? f.id === movement.formulaId : f.brand === movement.brand);
    if (matches.length !== 1 || !Number.isFinite(movement.grams) || movement.grams < 0) {
      throw new Error('No se identificó la fórmula original. Revisa el inventario.');
    }
    const item = matches[0];
    item.openRemainingGr = Math.round((Number(item.openRemainingGr ?? 0) + movement.grams) * 10) / 10;
    return { ...movement, remainingGr: item.openRemainingGr, refunded: true };
  }
  CB.inventory = { adjust, restore, parseFormulaMl, computeScoopsFromAmount, isFormulaSchedule };
})(window.CuidadoBebe);
