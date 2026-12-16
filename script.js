/* Bench Notes
   One file, four jobs: validate the inputs, do the dough maths, render the
   ledger, and lay out the schedule. The maths lives in calculate() and has no
   DOM access, so it can be checked by hand or in the console. */
(() => {
  'use strict';

  const STORAGE_KEY = 'benchnotes:v1';
  const GRAMS_PER_OZ = 28.3495;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const DEFAULTS = Object.freeze({
    loaves: 2, loafWeight: 750, hydration: 75, salt: 2, starter: 20, wholeWheat: 0,
    unit: 'g', mixTime: '18:00',
  });

  /* ---------- DOM ---------- */
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const form = $('#calc-form');
  if (!form) return;

  const fields = {
    loaves: $('#loaves'),
    loafWeight: $('#loaf-weight'),
    hydration: $('#hydration'),
    salt: $('#salt'),
    starter: $('#starter'),
    wholeWheat: $('#whole-wheat'),
  };
  const rangeInputs = Object.values(fields).filter((input) => input.type === 'range');
  const outputs = Object.fromEntries(rangeInputs.map((input) => [input.id, $(`output[for="${input.id}"]`)]));

  const unitGroup = $('#unit');
  const mixTime = $('#mix-time');
  const stepsList = $('#steps');
  const live = $('#live');
  // The step list is already in the HTML. JS only reads each step's duration
  // and fills in the clock times.
  const stepEls = $$('.step', stepsList).map((el) => ({
    minutes: Number(el.dataset.minutes),
    time: $('.step-time-value', el),
    day: $('.step-day', el),
  }));

  const ledgerBody = $('#ledger-body');
  const ledgerEmpty = $('#ledger-empty');
  const emptyReason = $('#ledger-empty-reason');
  const ledgerSub = $('#ledger-sub');
  const status = $('#status');

  const rowEls = Object.fromEntries($$('[data-row]').map((row) => [row.dataset.row, row]));
  const segEls = Object.fromEntries($$('[data-seg]').map((seg) => [seg.dataset.seg, seg]));
  const rowLabel = (key) => $('th', rowEls[key]).textContent.trim();

  const touched = new Set();      // number fields the user has already left once
  let latest = null;              // last valid result, used by "Copy recipe"
  let ready = false;              // no flashes or announcements until the first render is done

  /* ---------- Maths ---------- */

  // Percentages are of TOTAL flour, including the flour inside the starter.
  // Starter is 100% hydration, so half its weight is flour and half is water.
  function calculate({ loaves, loafWeight, hydration, salt, starter, wholeWheat }) {
    const total = loaves * loafWeight;
    const flourTotal = total / (1 + hydration / 100 + salt / 100);
    const starterGrams = (flourTotal * starter) / 100;
    const freshFlour = flourTotal - starterGrams / 2;

    return {
      total,
      flourTotal,
      grams: {
        flour: freshFlour * (1 - wholeWheat / 100),
        wholeWheat: (freshFlour * wholeWheat) / 100,
        water: (flourTotal * hydration) / 100 - starterGrams / 2,
        starter: starterGrams,
        salt: (flourTotal * salt) / 100,
      },
    };
  }

  function formatAmount(grams, unit, fine = false) {
    if (unit === 'oz') return (grams / GRAMS_PER_OZ).toFixed(fine ? 2 : 1);
    return grams.toFixed(fine ? 1 : 0);
  }

  const formatPercent = (grams, flourTotal) => `${((grams / flourTotal) * 100).toFixed(1)}%`;

  /* ---------- Validation ---------- */

  // Uses the browser's own validity state, so the rules live in the HTML
  // attributes (min, max, step, required) and are not repeated here.
  function errorMessage(input) {
    const { validity } = input;
    if (validity.valid) return '';

    const label = input.dataset.label;
    const unit = input.dataset.unit ?? '';

    if (validity.valueMissing || validity.badInput) return `Enter the ${label}.`;
    if (validity.rangeUnderflow || validity.rangeOverflow) {
      return `The ${label} must be between ${input.min} and ${input.max}${unit}.`;
    }
    if (validity.stepMismatch) return `The ${label} must be a whole number.`;
    return `The ${label} isn't valid.`;
  }

  function showError(input, message) {
    const slot = $(`#${input.id}-error`);
    if (!slot) return; // range inputs can't be invalid, so they have no error slot
    slot.textContent = message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  /* ---------- Storage ---------- */

  function save() {
    const state = { unit: getUnit(), mixTime: mixTime.value };
    for (const [key, input] of Object.entries(fields)) state[key] = input.value;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage can be blocked (private mode, policy). The page works without it.
    }
  }

  function restore() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      saved = {};
    }

    for (const [key, input] of Object.entries(fields)) {
      input.value = saved[key] ?? DEFAULTS[key];
      if (!input.checkValidity()) input.value = DEFAULTS[key];
    }

    mixTime.value = typeof saved.mixTime === 'string' ? saved.mixTime : DEFAULTS.mixTime;
    if (!mixTime.checkValidity()) mixTime.value = DEFAULTS.mixTime;

    const unit = saved.unit === 'oz' ? 'oz' : 'g';
    $$('input[name="unit"]').forEach((radio) => { radio.checked = radio.value === unit; });
  }

  const getUnit = () => $('input[name="unit"]:checked').value;

  /* ---------- Rendering ---------- */

  function setText(el, text) {
    if (el.textContent === text) return;
    el.textContent = text;
    if (!ready || reduceMotion.matches) return;
    el.animate(
      { backgroundColor: ['rgb(166 61 27 / .2)', 'transparent'] },
      { duration: 700, easing: 'ease-out' }
    );
  }

  function showRangeValues() {
    for (const input of rangeInputs) {
      const decimals = input.step.includes('.') ? 1 : 0;
      const text = `${Number(input.value).toFixed(decimals)}%`;
      outputs[input.id].textContent = text;
      input.setAttribute('aria-valuetext', text);
    }
  }

  function renderLedger(inputs, formula, unit) {
    const rows = [['flour', false], ['wholeWheat', false], ['water', false], ['starter', false], ['salt', true]];

    for (const [key, fine] of rows) {
      const grams = formula.grams[key];
      const row = rowEls[key];
      row.hidden = grams <= 0.0001; // no whole wheat, no whole-wheat row
      setText($('[data-pct]', row), formatPercent(grams, formula.flourTotal));
      setText($('[data-amt]', row), `${formatAmount(grams, unit, fine)} ${unit}`);
      segEls[key].style.width = `${(grams / formula.total) * 100}%`;
    }

    const totalRow = rowEls.total;
    setText($('[data-pct]', totalRow), formatPercent(formula.total, formula.flourTotal));
    setText($('[data-amt]', totalRow), `${formatAmount(formula.total, unit)} ${unit}`);

    const loaf = inputs.loaves === 1 ? 'loaf' : 'loaves';
    ledgerSub.textContent = `${inputs.loaves} ${loaf} × ${inputs.loafWeight} g`;
  }

  let saveTimer;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);   // not a localStorage write on every slider tick
  }
  window.addEventListener('pagehide', save);

  // Spoken summary, sent once the user pauses so dragging a slider
  // doesn't produce a stream of announcements.
  let liveTimer;
  function announceSoon(message) {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { live.textContent = message; }, 700);
  }

  function summary({ formula, unit }) {
    const parts = Object.entries(formula.grams)
      .filter(([, grams]) => grams > 0.0001)
      .map(([key, grams]) => `${rowLabel(key)} ${formatAmount(grams, unit, key === 'salt')} ${unit}`);
    return `Updated. ${parts.join(', ')}. Total ${formatAmount(formula.total, unit)} ${unit}.`;
  }

  function update() {
    saveSoon();
    showRangeValues();

    const problems = [];
    for (const input of Object.values(fields)) {
      const message = errorMessage(input);
      if (message) problems.push(message);
      if (!message || touched.has(input)) showError(input, message);
    }

    const ok = problems.length === 0;
    ledgerBody.hidden = !ok;
    ledgerEmpty.hidden = ok;

    if (!ok) {
      emptyReason.textContent = problems[0];
      latest = null;
      if (ready) announceSoon(`Can't calculate. ${problems[0]}`);
      return;
    }

    const inputs = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, Number(input.value)]));
    const formula = calculate(inputs);
    const unit = getUnit();

    renderLedger(inputs, formula, unit);
    latest = { inputs, formula, unit };
    if (ready) announceSoon(summary(latest));
  }

  /* ---------- Copy recipe ---------- */

  function buildRecipeText({ inputs, formula, unit }) {
    const lines = [
      `Bench Notes: ${inputs.loaves} × ${inputs.loafWeight} g`,
      `Hydration ${inputs.hydration}%, salt ${inputs.salt}%, starter ${inputs.starter}%, whole wheat ${inputs.wholeWheat}% of fresh flour`,
      '',
    ];

    for (const [key, grams] of Object.entries(formula.grams)) {
      if (grams <= 0.0001) continue;
      const label = rowLabel(key);
      const amount = `${formatAmount(grams, unit, key === 'salt')} ${unit}`;
      lines.push(`${label.padEnd(20)}${amount}`);
    }

    lines.push('', `${'Total dough'.padEnd(20)}${formatAmount(formula.total, unit)} ${unit}`);
    return lines.join('\n');
  }

  let statusTimer;
  function announce(message) {
    status.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
  }

  async function copyRecipe() {
    if (!latest) return;
    try {
      await navigator.clipboard.writeText(buildRecipeText(latest));
      announce('Recipe copied to the clipboard.');
    } catch {
      announce("Couldn't copy automatically. Select the table and copy it by hand.");
    }
  }

  /* ---------- Schedule ---------- */

  const clock = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });

  function updateSchedule() {
    const message = errorMessage(mixTime);
    showError(mixTime, message);
    stepsList.hidden = Boolean(message);
    if (message) return;

    const [hours, minutes] = mixTime.value.split(':').map(Number);
    // An arbitrary mid-winter date: no daylight-saving jumps, no month rollover
    const start = new Date(2000, 0, 3, hours, minutes);

    let elapsed = 0;
    for (const step of stepEls) {
      const at = new Date(start.getTime() + elapsed * 60000);
      const dayOffset = at.getDate() - start.getDate();

      step.time.textContent = clock.format(at);
      step.day.textContent = dayOffset === 0 ? '' : dayOffset === 1 ? 'next day' : `+${dayOffset} days`;
      elapsed += step.minutes;
    }
  }

  /* ---------- Events ---------- */

  form.addEventListener('submit', (event) => event.preventDefault()); // Enter shouldn't reload the page
  form.addEventListener('input', update);
  form.addEventListener('focusout', (event) => {
    if (event.target.type !== 'number') return;
    touched.add(event.target);
    update();
  });

  $('#reset').addEventListener('click', () => {
    for (const [key, input] of Object.entries(fields)) input.value = DEFAULTS[key];
    touched.clear();
    update();
    announce('Formula reset to the defaults.');
  });

  unitGroup.addEventListener('change', update);
  $('#copy').addEventListener('click', copyRecipe);

  mixTime.addEventListener('input', () => {
    updateSchedule();
    saveSoon();
  });

  /* ---------- Start ---------- */
  restore();
  update();
  updateSchedule();
  ready = true;
})();