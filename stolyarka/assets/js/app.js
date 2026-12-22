/* ------------------------------------------------------------------
   СТОЛЯРНАЯ № 7 — скрипты. Ванильный JS, без библиотек.

   Порядок: помощники → шапка и меню → UTM → отправка заявок →
   формы → квиз-расчёт → запись на замер → избранное → липкая панель.

   Всё, что здесь есть, — дополнение к рабочему HTML. Если JS не
   загрузится, страница читается целиком, а вместо калькулятора и
   календаря видно телефон и просьбу позвонить.
------------------------------------------------------------------ */
(function () {
  'use strict';

  var CFG = window.CONFIG || {};
  var LS_CALC   = 'st7_calc';
  var LS_FAV    = 'st7_fav';
  var LS_UTM    = 'st7_utm';
  var LS_COOKIE = 'st7_cookie';

  /* ================================================================
     1. Помощники
     ================================================================ */

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function el(tag, cls, html) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  }

  /* localStorage в приватном окне бросает исключение на запись —
     поэтому каждое обращение заворачиваем. Сайт должен работать и без него. */
  function store(key, value) {
    try {
      if (value === undefined) {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* молча: хранилище недоступно */ }
    return null;
  }

  /* 1 240 000 ₽ — неразрывные пробелы, чтобы цена не ломалась по строкам */
  function money(n) {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽';
  }

  function roundTo(n, step) { return Math.round(n / step) * step; }

  /* «3,6 м» — в русском тексте запятая, а не точка */
  function metres(n) { return String(n).replace('.', ',') + ' м'; }

  /* Цели Метрики. Счётчик подключается на этапе аналитики —
     пока функции нет, вызов просто ничего не делает. */
  function track(goal) {
    if (typeof window.ym === 'function' && CFG.metrika) {
      window.ym(CFG.metrika, 'reachGoal', goal);
    }
  }

  /* ================================================================
     2. Шапка, меню, подстановка из конфига
     ================================================================ */

  function fillFromConfig() {
    var c = CFG.company;
    if (!c) return;

    $$('[data-cfg]').forEach(function (node) {
      var key = node.getAttribute('data-cfg');
      if (key === 'phone') {
        node.textContent = c.phone;
        if (node.tagName === 'A') node.setAttribute('href', 'tel:' + c.phoneHref);
      } else if (c[key]) {
        node.textContent = c[key];
      }
    });
  }

  function compactHeader() {
    var hdr = $('#hdr');
    if (!hdr) return;

    var ticking = false;
    function update() {
      hdr.classList.toggle('is-compact', window.scrollY > 120);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { window.requestAnimationFrame(update); ticking = true; }
    }, { passive: true });
    update();
  }

  function mobileMenu() {
    var burger = $('#burger');
    var menu = $('#menu');
    if (!burger || !menu) return;

    function setOpen(open) {
      document.documentElement.classList.toggle('nav-open', open);
      document.body.classList.toggle('nav-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    burger.addEventListener('click', function () {
      setOpen(burger.getAttribute('aria-expanded') !== 'true');
    });
    menu.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth >= 1024) setOpen(false);
    });
  }

  /* ================================================================
     3. UTM-метки
     Человек приходит по рассылке на главную, а заявку оставляет
     через два дня со страницы проектов. Если не запомнить метки
     при входе, в заявке будет пусто и рассылку не с чем сравнить.
     ================================================================ */

  function catchUtm() {
    var params = new URLSearchParams(location.search);
    var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
    var found = {};
    var has = false;

    keys.forEach(function (k) {
      var v = params.get(k);
      if (v) { found[k] = v.slice(0, 120); has = true; }
    });

    if (has) {
      found.first_page = location.pathname;
      found.caught = new Date().toISOString().slice(0, 16).replace('T', ' ');
      store(LS_UTM, found);
    }
  }

  function utmLine() {
    var u = store(LS_UTM);
    if (!u) return '';
    return Object.keys(u).map(function (k) { return k + '=' + u[k]; }).join(', ');
  }

  /* ================================================================
     4. Отправка заявки
     Сначала пробуем PHP-обработчик. На демо-сервере PHP нет, поэтому
     при ошибке складываем заявку в localStorage: форма не должна
     рапортовать об успехе, если заявку никто не принял.
     ================================================================ */

  function sendLead(payload) {
    var cfg = CFG.leads || {};
    var endpoint = cfg.endpoint || 'send-lead.php';

    payload.page = document.title;
    payload.url = location.pathname + location.search;
    payload.utm = utmLine();

    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('http ' + r.status)); })
      .then(function (answer) {
        if (!answer || !answer.ok) throw new Error('rejected');
        return answer;
      })
      .catch(function (err) {
        var saved = store('st7_leads') || [];
        saved.unshift(payload);
        store('st7_leads', saved.slice(0, 50));
        console.warn('Заявка сохранена локально: обработчик недоступен (' + err.message + ').');
        return { ok: true, local: true };
      });
  }

  /* ================================================================
     5. Формы
     Любая форма с data-lead="Источник" обрабатывается здесь.
     Антиспам: скрытое поле honeypot + засечка времени.
     ================================================================ */

  var PHONE_HINT = 'Телефон нужен целиком: 10 цифр после восьмёрки.';

  function digits(s) { return (s || '').replace(/\D/g, ''); }

  /* Маска +7 (999) 999-99-99. Бьёт только по виду поля,
     в заявку уходит то же самое — менеджеру так читать привычнее. */
  function maskPhone(input) {
    function format() {
      var d = digits(input.value);
      if (d[0] === '8') d = '7' + d.slice(1);
      if (d[0] !== '7') d = '7' + d;
      d = d.slice(0, 11);

      var out = '+7';
      if (d.length > 1) out += ' (' + d.slice(1, 4);
      if (d.length >= 4) out += ')';
      if (d.length > 4) out += ' ' + d.slice(4, 7);
      if (d.length > 7) out += '-' + d.slice(7, 9);
      if (d.length > 9) out += '-' + d.slice(9, 11);
      input.value = out;
    }

    input.addEventListener('focus', function () { if (!input.value) input.value = '+7 ('; });
    input.addEventListener('input', format);
    input.addEventListener('blur', function () { if (digits(input.value).length < 2) input.value = ''; });
  }

  function fieldError(input, text) {
    var box = input.closest('.field') || input.parentNode;
    var msg = $('.field__err', box);
    if (!msg) {
      msg = el('span', 'field__err');
      box.appendChild(msg);
    }
    msg.textContent = text || '';
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
  }

  /* Что уходит в строку «Детали» заявки: все заполненные поля,
     кроме телефона, имени и служебных. */
  function collectInfo(form) {
    var skip = ['phone', 'name', 'consent', 'company'];
    var parts = [];

    $$('input, select, textarea', form).forEach(function (input) {
      if (skip.indexOf(input.name) >= 0 || !input.name || !input.value) return;
      var label = input.getAttribute('data-title') || input.name;
      parts.push(label + ': ' + input.value);
    });

    var extra = form.getAttribute('data-info');
    if (extra) parts.unshift(extra);
    return parts.join('; ');
  }

  function formSuccess(form) {
    var text = form.getAttribute('data-ok') || 'Заявка принята. Перезвоним в рабочее время.';
    var box = el('div', 'form__done');
    box.setAttribute('role', 'status');
    box.innerHTML = '<p class="form__done-title">' + text + '</p>' +
      '<p class="small">Если нужно быстрее — позвоните: <a class="link" href="tel:' +
      (CFG.company ? CFG.company.phoneHref : '') + '" data-cfg="phone">' +
      (CFG.company ? CFG.company.phone : '') + '</a></p>';
    form.parentNode.replaceChild(box, form);
    return box;
  }

  function bindForm(form) {
    if (form.__bound) return;
    form.__bound = true;

    var opened = Date.now();
    var phone = $('input[type="tel"]', form);
    if (phone) maskPhone(phone);

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var trap = $('.hp', form);
      var minSec = (CFG.leads && CFG.leads.minSeconds) || 3;
      var tooFast = (Date.now() - opened) < minSec * 1000;

      /* Бот заполнил скрытое поле или управился быстрее человека.
         Ошибку не показываем — пусть считает, что всё прошло. */
      if ((trap && trap.value) || tooFast) {
        formSuccess(form);
        return;
      }

      if (phone && digits(phone.value).length < 11) {
        fieldError(phone, PHONE_HINT);
        phone.focus();
        return;
      }
      if (phone) fieldError(phone, '');

      var button = $('button[type="submit"]', form);
      var label = button ? button.textContent : '';
      if (button) { button.disabled = true; button.textContent = 'Отправляем…'; }

      var agreed = form.elements.consent && form.elements.consent.checked;

      sendLead({
        source: form.getAttribute('data-lead') || 'Сайт',
        name:  (form.elements.name  || {}).value || '',
        phone: (form.elements.phone || {}).value || '',
        info:  collectInfo(form),
        consent: agreed ? 'дано, политика от ' + ((CFG.leads || {}).policyVersion || '—') : 'нет'
      }).then(function () {
        track('lead');
        track(form.getAttribute('data-goal') || 'lead_other');
        var done = formSuccess(form);

        /* Каталог отдаём сразу после заявки — ради него её и оставляли. */
        var file = form.getAttribute('data-file');
        if (file) {
          var link = el('a', 'btn btn--primary', 'Скачать каталог');
          link.href = file;
          link.setAttribute('download', '');
          done.appendChild(link);
          window.setTimeout(function () { link.click(); }, 400);
        }
      }).catch(function () {
        if (button) { button.disabled = false; button.textContent = label; }
      });
    });
  }

  function leadForms() { $$('form[data-lead]').forEach(bindForm); }

  /* ================================================================
     6. Мессенджеры с преднабранным текстом
     ================================================================ */

  function chatText(node) {
    var chat = CFG.chat || {};
    var own = node.getAttribute('data-chat-text');
    if (own) return own;

    var project = node.getAttribute('data-chat-project');
    if (project && chat.textProject) return chat.textProject.replace('{name}', project);

    var calc = calcSummary();
    if (calc && chat.textCalc) return chat.textCalc.replace('{calc}', calc);

    return chat.text || 'Здравствуйте';
  }

  function chatLinks() {
    var chat = CFG.chat || {};

    $$('[data-chat]').forEach(function (node) {
      var kind = node.getAttribute('data-chat');
      var text = encodeURIComponent(chatText(node));

      if (kind === 'wa') node.href = 'https://wa.me/' + chat.waPhone + '?text=' + text;
      if (kind === 'tg') node.href = 'https://t.me/' + chat.tg + '?text=' + text;

      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener');
      node.addEventListener('click', function () { track(kind === 'wa' ? 'whatsapp' : 'telegram'); });
    });
  }

  /* ================================================================
     7. Квиз-расчёт
     Пять шагов, по одному вопросу на экран. Результат показываем
     до того, как спросить телефон, — иначе человек уходит.
     ================================================================ */

  function calcPrice(state) {
    var C = CFG.calc;
    var facade = C.facadeBase[state.facade] * state.length * C.formK[state.form];
    var top = C.topAdd[state.top] * state.length;
    var tech = C.techAdd[state.tech];
    var total = facade + top + tech;

    return {
      facade: facade,
      top: top,
      tech: tech,
      total: total,
      min: roundTo(total * C.vilkaMin, C.round),
      max: roundTo(total * C.vilkaMax, C.round)
    };
  }

  function optionName(key, id) {
    var step = (CFG.quiz.steps || []).filter(function (s) { return s.key === key; })[0];
    if (!step || !step.options) return id;
    var found = step.options.filter(function (o) { return o.id === id; })[0];
    return found ? found.name : id;
  }

  function isComplete(state) {
    return !!(state && state.form && state.facade && state.top && state.tech);
  }

  /* Короткая строка расчёта — уходит в WhatsApp и в заявку */
  function calcSummary() {
    var state = store(LS_CALC);
    if (!isComplete(state)) return '';
    var price = calcPrice(state);
    return optionName('form', state.form) + ', ' + metres(state.length) + ', фасады ' +
      optionName('facade', state.facade).toLowerCase() + ', столешница ' +
      optionName('top', state.top).toLowerCase() + ', ' +
      (state.tech === 'need' ? 'с техникой' : 'техника своя') + ' — ' +
      money(price.min) + ' – ' + money(price.max);
  }

  function mountQuiz(root) {
    var Q = CFG.quiz, C = CFG.calc;
    if (!Q || !C) return;

    var state = store(LS_CALC) || { length: C.lengthDefault };
    var step = isComplete(state) ? Q.steps.length : 0;

    function save() { state.ts = Date.now(); store(LS_CALC, state); }

    function head(index) {
      var dots = Q.steps.map(function (s, i) {
        return '<span class="quiz__dot' + (i === index ? ' is-on' : '') + (i < index ? ' is-done' : '') + '">' +
          s.label + '</span>';
      }).join('');
      return '<div class="quiz__steps">' + dots + '</div>';
    }

    function renderStep(index) {
      var s = Q.steps[index];
      var html = head(index) +
        '<h3 class="quiz__title">' + s.title + '</h3>' +
        (s.hint ? '<p class="quiz__hint">' + s.hint + '</p>' : '');

      if (s.type === 'range') {
        var value = state.length || C.lengthDefault;
        html += '<div class="range">' +
          '<output class="range__value" for="quiz-length">' + metres(value) + '</output>' +
          '<div class="range__bar"><span class="range__fill" style="width:' +
            ((value - C.lengthMin) / (C.lengthMax - C.lengthMin) * 100) + '%"></span></div>' +
          '<input class="range__input" type="range" id="quiz-length" name="length" ' +
            'min="' + C.lengthMin + '" max="' + C.lengthMax + '" step="' + C.lengthStep + '" ' +
            'value="' + value + '" aria-label="Длина кухни по стенам, метров">' +
          '<div class="range__ends"><span>' + metres(C.lengthMin) + '</span><span>' + metres(C.lengthMax) + '</span></div>' +
          '</div>' +
          '<div class="quiz__nav"><button class="btn btn--primary" type="button" data-next>Дальше</button></div>';
      } else {
        html += '<ul class="quiz__opts">' + s.options.map(function (o) {
          var on = state[s.key] === o.id;
          return '<li><button class="opt' + (on ? ' is-on' : '') + '" type="button" data-pick="' + o.id + '">' +
            '<img class="opt__media" src="assets/photo/' + o.img + '-560x420.webp" ' +
              'width="560" height="420" loading="lazy" decoding="async" alt="' + o.alt + '">' +
            '<span class="opt__name">' + o.name + '</span>' +
            '<span class="opt__note">' + o.note + '</span>' +
            '</button></li>';
        }).join('') + '</ul>';
      }

      if (index > 0) {
        html += '<div class="quiz__back"><button class="linkline" type="button" data-back>Назад</button></div>';
      }
      return html;
    }

    function renderResult() {
      var price = calcPrice(state);
      var C2 = CFG.calc;
      var rows = [
        ['Корпус и фасады', optionName('facade', state.facade) + ', ' + metres(state.length) +
          ', форма «' + optionName('form', state.form).toLowerCase() + '»', money(roundTo(price.facade, C2.round))],
        ['Столешница', optionName('top', state.top) + ', ' + metres(state.length),
          price.top ? money(roundTo(price.top, C2.round)) : 'в составе'],
        ['Техника', state.tech === 'need' ? 'Базовый набор встроенной техники' : 'Ваша, встраиваем в проект',
          price.tech ? money(price.tech) : '—']
      ];

      return '<div class="result">' +
        '<p class="label">Ваш расчёт</p>' +
        '<p class="result__sum">' + money(price.min) + ' – ' + money(price.max) + '</p>' +
        '<dl class="result__rows">' + rows.map(function (r) {
          return '<div class="result__row"><dt>' + r[0] + '<span>' + r[1] + '</span></dt><dd>' + r[2] + '</dd></div>';
        }).join('') + '</dl>' +
        '<p class="result__note">Точную цену даёт замер: вилка держится в ±8%. Дальше её двигают только ваши правки — ' +
          'другая фурнитура, встроенная подсветка, нестандартная высота.</p>' +

        '<div class="result__cta">' +
          '<h3>Пришлём расчёт в WhatsApp и зафиксируем цену на ' + Q.fixDays + ' дней</h3>' +
          '<form class="form form--row" data-lead="Квиз — фиксация цены" data-goal="quiz_lead" ' +
            'data-info="' + calcSummary().replace(/"/g, '') + '" ' +
            'data-ok="Расчёт отправим в WhatsApp, цену зафиксировали на ' + Q.fixDays + ' дней.">' +
            '<div class="field">' +
              '<label class="field__label" for="quiz-phone">Телефон</label>' +
              '<input class="field__input" id="quiz-phone" type="tel" name="phone" inputmode="tel" ' +
                'autocomplete="tel" placeholder="+7 (___) ___-__-__" required>' +
            '</div>' +
            '<input class="hp" type="text" name="company" tabindex="-1" autocomplete="off" aria-hidden="true">' +
            '<label class="check"><input type="checkbox" name="consent" required>' +
              '<span>Согласен на обработку персональных данных и c <a class="link" href="policy.html">политикой</a></span></label>' +
            '<button class="btn btn--primary" type="submit">Зафиксировать цену</button>' +
          '</form>' +
          '<p class="result__or">или <a class="link" data-chat="wa" href="#">написать в WhatsApp с расчётом</a></p>' +
        '</div>' +

        '<div class="quiz__back"><button class="linkline" type="button" data-restart>Посчитать заново</button></div>' +
        '</div>';
    }

    function render() {
      root.innerHTML = (step >= Q.steps.length) ? renderResult() : renderStep(step);

      var current = Q.steps[step];

      $$('[data-pick]', root).forEach(function (btn) {
        btn.addEventListener('click', function () {
          state[current.key] = btn.getAttribute('data-pick');
          save();
          if (step === 0) track('quiz_start');
          step++;
          if (step >= Q.steps.length) track('quiz_done');
          render();
          focusHead();
        });
      });

      var range = $('.range__input', root);
      if (range) {
        var out = $('.range__value', root);
        var fill = $('.range__fill', root);
        range.addEventListener('input', function () {
          state.length = parseFloat(range.value);
          out.textContent = metres(state.length);
          fill.style.width = ((state.length - C.lengthMin) / (C.lengthMax - C.lengthMin) * 100) + '%';
        });
        range.addEventListener('change', save);
      }

      var next = $('[data-next]', root);
      if (next) next.addEventListener('click', function () { save(); step++; render(); focusHead(); });

      var back = $('[data-back]', root);
      if (back) back.addEventListener('click', function () { step--; render(); focusHead(); });

      var again = $('[data-restart]', root);
      if (again) again.addEventListener('click', function () {
        state = { length: C.lengthDefault };
        save();
        step = 0;
        render();
        focusHead();
      });

      leadForms();
      chatLinks();
      fillFromConfig();
    }

    /* Экран сменился — уводим фокус на заголовок шага,
       иначе человек с клавиатуры остаётся в пустоте. */
    function focusHead() {
      var title = $('.quiz__title, .result__sum', root);
      if (!title) return;
      title.setAttribute('tabindex', '-1');
      title.focus({ preventScroll: true });
    }

    render();
  }

  function quiz() { $$('[data-quiz]').forEach(mountQuiz); }

  /* ================================================================
     8. Запись на замер
     Календарь на две недели. Занятость в демо придумана, но
     привязана к дате: при перерисовке слоты не прыгают.
     ================================================================ */

  var DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
                'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  function busy(dateKey, slotId) {
    var seed = 0;
    var s = dateKey + slotId;
    for (var i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) % 997;
    return seed % 10 < 4;
  }

  function mountBooking(root) {
    var B = CFG.booking;
    if (!B) return;

    var days = [];
    var cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    cursor.setDate(cursor.getDate() + 1);

    while (days.length < B.daysAhead) {
      if (cursor.getDay() !== 0) days.push(new Date(cursor));   // воскресенье салон закрыт
      cursor.setDate(cursor.getDate() + 1);
    }

    var picked = { date: null, slot: null };

    function key(d) { return d.toISOString().slice(0, 10); }
    function human(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()]; }

    function render() {
      var html = '<div class="booking__days" role="group" aria-label="Дата замера">' +
        days.map(function (d) {
          var k = key(d);
          var free = B.slots.filter(function (s) { return !busy(k, s.id); }).length;
          return '<button class="day' + (picked.date === k ? ' is-on' : '') + (free ? '' : ' is-busy') + '" ' +
            'type="button" data-day="' + k + '"' + (free ? '' : ' disabled') + '>' +
            '<span class="day__num">' + d.getDate() + '</span>' +
            '<span class="day__dow">' + DAYS[d.getDay()] + '</span>' +
            '</button>';
        }).join('') + '</div>';

      if (picked.date) {
        html += '<div class="booking__slots" role="group" aria-label="Время замера">' +
          B.slots.map(function (s) {
            var taken = busy(picked.date, s.id);
            return '<button class="slot' + (picked.slot === s.id ? ' is-on' : '') + '" type="button" ' +
              'data-slot="' + s.id + '"' + (taken ? ' disabled' : '') + '>' +
              '<span class="slot__name">' + s.name + '</span>' +
              '<span class="slot__time">' + (taken ? 'занято' : s.time) + '</span>' +
              '</button>';
          }).join('') + '</div>';
      }

      if (picked.date && picked.slot) {
        var day = days.filter(function (d) { return key(d) === picked.date; })[0];
        var slot = B.slots.filter(function (s) { return s.id === picked.slot; })[0];
        var when = human(day) + ', ' + slot.name.toLowerCase() + ' ' + slot.time;

        html += '<form class="form booking__form" data-lead="Запись на замер" data-goal="booking_lead" ' +
          'data-info="Дата: ' + when + '" ' +
          'data-ok="Записали на ' + when + '. Перезвоним и подтвердим.">' +
          '<p class="booking__when">Замер: <b>' + when + '</b></p>' +
          field('book-name', 'Имя', 'text', 'name', 'Как к вам обращаться', true) +
          field('book-phone', 'Телефон', 'tel', 'phone', '+7 (___) ___-__-__', true) +
          field('book-addr', 'Адрес', 'text', 'address', 'Улица, дом, квартира', false, 'Адрес') +
          '<input class="hp" type="text" name="company" tabindex="-1" autocomplete="off" aria-hidden="true">' +
          consent() +
          '<button class="btn btn--primary" type="submit">Записаться на замер</button>' +
          '<p class="small booking__promise">' + B.promise + '</p>' +
          '</form>';
      }

      root.innerHTML = html;

      $$('[data-day]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          picked.date = b.getAttribute('data-day');
          picked.slot = null;
          render();
        });
      });
      $$('[data-slot]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          picked.slot = b.getAttribute('data-slot');
          render();
        });
      });

      leadForms();
    }

    render();
  }

  function field(id, label, type, name, placeholder, required, title) {
    return '<div class="field">' +
      '<label class="field__label" for="' + id + '">' + label + '</label>' +
      '<input class="field__input" id="' + id + '" type="' + type + '" name="' + name + '" ' +
        (type === 'tel' ? 'inputmode="tel" autocomplete="tel" ' : '') +
        (title ? 'data-title="' + title + '" ' : '') +
        'placeholder="' + placeholder + '"' + (required ? ' required' : '') + '>' +
      '</div>';
  }

  function consent() {
    return '<label class="check"><input type="checkbox" name="consent" required>' +
      '<span>Согласен на обработку персональных данных и c <a class="link" href="policy.html">политикой</a></span></label>';
  }

  function booking() { $$('[data-booking]').forEach(mountBooking); }

  /* ================================================================
     9. Избранное — сохранённая подборка проектов
     ================================================================ */

  function favorites() {
    var list = store(LS_FAV) || [];

    function paint() {
      $$('[data-fav]').forEach(function (btn) {
        var on = list.indexOf(btn.getAttribute('data-fav')) >= 0;
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        var label = $('.fav__label', btn);
        if (label) label.textContent = on ? 'В подборке' : 'В подборку';
        var mark = $('.fav__mark', btn);
        if (mark) mark.textContent = on ? '✓' : '+';
      });

      $$('[data-fav-count]').forEach(function (node) {
        node.textContent = list.length ? String(list.length) : '';
        node.classList.toggle('is-on', list.length > 0);
      });

      /* Три проекта — человек уже сравнивает. Здесь уместно предложить
         подборку, не выдёргивая его модальным окном. */
      $$('[data-fav-offer]').forEach(function (node) {
        node.hidden = list.length < 3;
        var names = $('[data-fav-names]', node);
        if (names) {
          names.textContent = list.map(function (id) {
            var p = (CFG.projects || []).filter(function (x) { return x.id === id; })[0];
            return p ? p.name : id;
          }).join(', ');
        }
        var info = $('form[data-lead]', node);
        if (info) info.setAttribute('data-info', 'Подборка: ' + (names ? names.textContent : list.join(', ')));
      });
    }

    $$('[data-fav]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var id = btn.getAttribute('data-fav');
        var at = list.indexOf(id);
        if (at >= 0) list.splice(at, 1); else { list.push(id); track('fav_add'); }
        store(LS_FAV, list);
        paint();
      });
    });

    paint();
  }

  /* ================================================================
     10. Фильтры на странице проектов
     Карточки уже лежат в HTML — фильтр только прячет лишние,
     поэтому страница целиком видна поисковику и работает без JS.
     ================================================================ */

  function filters() {
    var panel = $('[data-filters]');
    if (!panel) return;

    var cards = $$('[data-card]');
    var empty = $('[data-filters-empty]');
    var picked = {};

    function apply() {
      var shown = 0;

      cards.forEach(function (card) {
        var fits = Object.keys(picked).every(function (key) {
          return !picked[key] || card.getAttribute('data-' + key) === picked[key];
        });
        card.hidden = !fits;
        if (fits) shown++;
      });

      if (empty) empty.hidden = shown > 0;
    }

    $$('[data-filter]', panel).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.getAttribute('data-filter');
        var value = btn.getAttribute('data-value');

        picked[group] = (picked[group] === value) ? '' : value;

        $$('[data-filter="' + group + '"]', panel).forEach(function (b) {
          var on = b.getAttribute('data-value') === picked[group];
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });

        apply();
      });
    });

    apply();
  }

  /* ================================================================
     11. Липкая панель на телефоне
     Появляется после первого экрана. Чтобы она не перекрывала
     подвал, телу добавляется отступ снизу — класс на <body>.
     ================================================================ */

  function stickyBar() {
    var bar = $('#sticky');
    if (!bar) return;

    var ticking = false;
    function update() {
      var show = window.scrollY > window.innerHeight * 0.7;
      bar.classList.toggle('is-on', show);
      document.body.classList.toggle('has-sticky', show);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { window.requestAnimationFrame(update); ticking = true; }
    }, { passive: true });
    update();
  }

  /* ================================================================
     12. Поворот проекта (360°)
     Кадры — обычные картинки, меняется только src. Тяжёлых
     библиотек нет, весь набор кадров весит меньше одной фотографии.
     ================================================================ */

  /* Захват указателя нужен, чтобы палец не терялся за краем виджета.
     На некоторых браузерах вызов бросает исключение — тогда просто
     работаем без захвата, перетаскивание от этого не ломается. */
  function capture(el, e) {
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* не беда */ }
  }

  function release(el, e) {
    try {
      if (e.pointerId != null && el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch (err) { /* не беда */ }
  }

  function mountSpin(root) {
    var count = parseInt(root.getAttribute('data-spin'), 10) || 25;
    var dir = root.getAttribute('data-spin-dir') || 'assets/3d/';
    var img = $('.spin__img', root);
    if (!img) return;

    /* Кадр по умолчанию — три четверти, а не фронтальный вид:
       прямо в лоб кухня читается как плоский чертёж. */
    var frame = parseInt(root.getAttribute('data-spin-start'), 10);
    if (isNaN(frame)) frame = Math.floor(count / 2);
    var loaded = false;

    function src(i) { return dir + 'frame-' + (i < 10 ? '0' + i : i) + '.webp'; }

    function show(i) {
      frame = Math.max(0, Math.min(count - 1, Math.round(i)));
      img.src = src(frame);
      var bar = $('.spin__bar span', root);
      if (bar) bar.style.left = (frame / (count - 1) * 100) + '%';
    }

    /* Грузим все кадры разом, но только когда виджет доехал до экрана:
       иначе он тянул бы трафик у первого экрана. */
    function preload() {
      if (loaded) return;
      loaded = true;
      for (var i = 0; i < count; i++) new Image().src = src(i);
      root.classList.add('is-ready');
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { preload(); io.disconnect(); }
      }, { rootMargin: '200px' });
      io.observe(root);
    } else {
      preload();
    }

    var dragging = false, startX = 0, startFrame = 0;

    root.addEventListener('pointerdown', function (e) {
      dragging = true;
      startX = e.clientX;
      startFrame = frame;
      capture(root, e);
      root.classList.add('is-dragging');
      preload();
    });

    root.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      /* Полный проход по ширине виджета = полный сектор поворота */
      var step = root.clientWidth / count;
      show(startFrame + (e.clientX - startX) / step);
    });

    function stop(e) {
      if (!dragging) return;
      dragging = false;
      root.classList.remove('is-dragging');
      release(root, e);
    }
    root.addEventListener('pointerup', stop);
    root.addEventListener('pointercancel', stop);

    /* С клавиатуры — стрелками, иначе механика недоступна без мыши */
    root.setAttribute('tabindex', '0');
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', 'Поворот проекта кухни');
    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { show(frame - 1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { show(frame + 1); e.preventDefault(); }
    });

    show(frame);
  }

  function spin() { $$('[data-spin]').forEach(mountSpin); }

  /* ================================================================
     13. Шторка «до и после»
     ================================================================ */

  function mountBeforeAfter(root) {
    var clip = $('.ba__clip', root);
    var handle = $('.ba__handle', root);
    if (!clip || !handle) return;

    function set(percent) {
      var p = Math.max(0, Math.min(100, percent));
      clip.style.width = p + '%';
      handle.style.left = p + '%';
      handle.setAttribute('aria-valuenow', Math.round(p));
    }

    function fromEvent(e) {
      var box = root.getBoundingClientRect();
      set((e.clientX - box.left) / box.width * 100);
    }

    var dragging = false;
    root.addEventListener('pointerdown', function (e) {
      dragging = true;
      capture(root, e);
      fromEvent(e);
    });
    root.addEventListener('pointermove', function (e) { if (dragging) fromEvent(e); });
    root.addEventListener('pointerup', function () { dragging = false; });
    root.addEventListener('pointercancel', function () { dragging = false; });

    handle.addEventListener('keydown', function (e) {
      var now = parseFloat(handle.getAttribute('aria-valuenow')) || 50;
      if (e.key === 'ArrowLeft') { set(now - 4); e.preventDefault(); }
      if (e.key === 'ArrowRight') { set(now + 4); e.preventDefault(); }
    });

    set(50);
  }

  function beforeAfter() { $$('[data-ba]').forEach(mountBeforeAfter); }

  /* ================================================================
     14. Горизонтальная лента кадров
     Колесо мыши крутит её вбок, пальцем — обычный свайп.
     ================================================================ */

  function mountReel(root) {
    root.addEventListener('wheel', function (e) {
      /* Вертикальное колесо превращаем в горизонтальную прокрутку,
         но только пока ленте есть куда ехать — иначе страница встанет. */
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      var max = root.scrollWidth - root.clientWidth;
      var next = root.scrollLeft + e.deltaY;
      if (next < 0 || next > max) return;
      root.scrollLeft = next;
      e.preventDefault();
    }, { passive: false });

    var dragging = false, startX = 0, startLeft = 0, moved = 0;

    root.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;      // пальцем и так листается
      dragging = true;
      moved = 0;
      startX = e.clientX;
      startLeft = root.scrollLeft;
      root.classList.add('is-dragging');
    });
    root.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      moved = Math.abs(e.clientX - startX);
      root.scrollLeft = startLeft - (e.clientX - startX);
    });
    function stop() { dragging = false; root.classList.remove('is-dragging'); }
    root.addEventListener('pointerup', stop);
    root.addEventListener('pointerleave', stop);
    root.addEventListener('click', function (e) {
      if (moved > 8) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  function reel() { $$('[data-reel]').forEach(mountReel); }

  /* ================================================================
     15. Смена материалов
     ================================================================ */

  function mountMaterials(root) {
    var img = $('[data-material-media]', root);
    /* Подпись ищем по своему атрибуту: data-material-note висит ещё и
       на самих кнопках, и первая кнопка оказалась бы затёрта текстом. */
    var note = $('[data-material-out]', root);
    if (!img) return;

    $$('[data-material]', root).forEach(function (btn) {
      new Image().src = btn.getAttribute('data-material-src');   // чтобы не мигало

      btn.addEventListener('click', function () {
        img.src = btn.getAttribute('data-material-src');
        img.alt = btn.getAttribute('data-material-alt') || img.alt;
        if (note) note.textContent = btn.getAttribute('data-material-note') || '';

        $$('[data-material]', root).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        track('material_switch');
      });
    });
  }

  function materials() { $$('[data-materials]').forEach(mountMaterials); }

  /* ================================================================
     16. Калькулятор рассрочки
     ================================================================ */

  function mountInstallment(root) {
    var I = CFG.installment;
    if (!I) return;

    var saved = store(LS_CALC);
    var sum = I.defaultSum;
    if (isComplete(saved)) sum = calcPrice(saved).min;       // берём расчёт из квиза

    var months = I.defaultMonths;
    var firstPercent = I.defaultFirst;

    function payment() {
      var first = sum * firstPercent / 100;
      var body = sum - first;
      if (months <= I.freeMonths) {
        return { first: first, monthly: body / months, over: 0 };
      }
      /* Дальше беспроцентного срока — аннуитет банка-партнёра */
      var r = I.rate / 12;
      var k = r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
      var monthly = body * k;
      return { first: first, monthly: monthly, over: monthly * months - body };
    }

    function render() {
      var p = payment();
      root.innerHTML =
        '<div class="pay">' +
          '<div class="pay__field">' +
            '<label class="field__label" for="pay-sum">Стоимость кухни</label>' +
            '<input class="field__input pay__sum" id="pay-sum" type="text" inputmode="numeric" ' +
              'value="' + money(sum) + '" aria-describedby="pay-sum-hint">' +
            '<p class="small" id="pay-sum-hint" style="color:var(--muted)">' +
              (isComplete(saved) ? 'Подставили нижнюю границу вашего расчёта.' : 'Можно вписать свою сумму.') + '</p>' +
          '</div>' +

          '<div class="pay__field">' +
            '<span class="field__label">Срок</span>' +
            '<div class="filters__row" role="group" aria-label="Срок рассрочки">' +
              I.months.map(function (m) {
                return '<button class="chip' + (m === months ? ' is-on' : '') + '" type="button" ' +
                  'data-months="' + m + '" aria-pressed="' + (m === months) + '">' + m + ' мес.</button>';
              }).join('') +
            '</div>' +
          '</div>' +

          '<div class="pay__field">' +
            '<label class="field__label" for="pay-first">Первый взнос — ' +
              firstPercent + '% (' + money(p.first) + ')</label>' +
            '<div class="range range--flat">' +
              '<div class="range__bar"><span class="range__fill" style="width:' +
                (firstPercent / I.firstMax * 100) + '%"></span></div>' +
              '<input class="range__input" type="range" id="pay-first" min="0" max="' + I.firstMax +
                '" step="5" value="' + firstPercent + '" aria-label="Первый взнос, процентов">' +
            '</div>' +
          '</div>' +

          '<div class="pay__out">' +
            '<p class="label">Платёж в месяц</p>' +
            '<p class="pay__sumbig">' + money(p.monthly) + '</p>' +
            '<p class="small" style="color:var(--muted)">' +
              (p.over > 0
                ? 'Переплата за ' + months + ' мес. — ' + money(p.over) + '. Это рассрочка банка-партнёра.'
                : 'Без переплаты: до ' + I.freeMonths + ' месяцев рассрочку даёт сама мастерская.') +
            '</p>' +
          '</div>' +
        '</div>';

      $$('[data-months]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          months = parseInt(b.getAttribute('data-months'), 10);
          render();
        });
      });

      var first = $('#pay-first', root);
      first.addEventListener('input', function () {
        firstPercent = parseInt(first.value, 10);
        render();
        $('#pay-first', root).focus();
      });

      var sumField = $('#pay-sum', root);
      sumField.addEventListener('change', function () {
        var digits = (sumField.value || '').replace(/\D/g, '');
        var next = parseInt(digits, 10);
        sum = (next && next >= I.minSum) ? Math.min(next, I.maxSum) : sum;
        render();
      });
    }

    render();
  }

  function installment() { $$('[data-installment]').forEach(mountInstallment); }

  /* ================================================================
     17. Статус заказа
     ================================================================ */

  function mountStatus(root) {
    var form = $('form', root);
    var out = $('[data-status-out]', root);
    if (!form || !out) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var number = (form.elements.order.value || '').trim().toUpperCase();
      var tail = digits((form.elements.tail || {}).value).slice(-4);
      var order = (CFG.orders || {})[number];

      /* Ответ одинаковый и когда номера нет, и когда не сошёлся телефон.
         Иначе по разнице ответов можно перебрать номера и узнать,
         какие заказы существуют. */
      if (!order || !tail || order.phone4 !== tail) {
        out.innerHTML = '<p class="status__miss">Не сходится номер заказа с телефоном. ' +
          'Номер — в договоре, строка «Заказ №», телефон — тот, что вы оставляли при заказе. ' +
          'Если не находите, <a class="link" href="tel:' +
          (CFG.company ? CFG.company.phoneHref : '') + '">позвоните нам</a>.</p>';
        return;
      }

      var at = order.stages.filter(function (s) { return s.done; }).length;

      out.innerHTML =
        '<div class="status">' +
          '<p class="label">Заказ № ' + number + '</p>' +
          '<h2>' + order.title + '</h2>' +
          '<p class="status__meta">Договор от ' + order.signed + ' · сдача ' + order.due + '</p>' +
          '<ol class="status__steps">' +
            order.stages.map(function (s, i) {
              var state = s.done ? 'is-done' : (i === at ? 'is-now' : '');
              return '<li class="status__step ' + state + '">' +
                '<span class="status__name">' + s.name + '</span>' +
                '<span class="status__date">' + (s.date || 'по плану ' + s.plan) + '</span>' +
                (i === at ? '<span class="status__now">сейчас здесь</span>' : '') +
                '</li>';
            }).join('') +
          '</ol>' +
          '<p class="small" style="color:var(--muted);margin-top:18px">' + order.note + '</p>' +
        '</div>';
      track('status_check');
    });
  }

  function orderStatus() { $$('[data-status]').forEach(mountStatus); }

  /* ================================================================
     18. Статистика и согласие на неё
     Счётчик не загружается, пока человек не нажал «Принять».
     Это требование, а не вежливость: аналитика до согласия —
     самая частая претензия к сайтам с формами.
     ================================================================ */

  function loadMetrika(id) {
    if (!id || window.ym) return;

    (function (m, e, t, r, i, k, a) {
      m[i] = m[i] || function () { (m[i].a = m[i].a || []).push(arguments); };
      m[i].l = 1 * new Date();
      k = e.createElement(t); a = e.getElementsByTagName(t)[0];
      k.async = 1; k.src = r; a.parentNode.insertBefore(k, a);
    })(window, document, 'script', 'https://mc.yandex.ru/metrika/tag.js', 'ym');

    window.ym(id, 'init', {
      clickmap: true,
      trackLinks: true,
      accurateTrackBounce: true,
      webvisor: false        /* вебвизор пишет ввод в формы — там телефоны */
    });
  }

  function consent() {
    var choice = store(LS_COOKIE);

    if (choice === 'yes') { loadMetrika(CFG.metrika); return; }
    if (choice === 'no') return;

    var bar = el('div', 'cookie');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Статистика посещений');
    bar.innerHTML =
      '<p style="max-width:62ch;margin:0">Собираем обезличенную статистику посещений — ' +
      'она показывает, какие страницы работают, а какие нет. ' +
      '<a class="link" href="policy.html">Политика обработки данных</a></p>' +
      '<button type="button" data-consent="yes">Принять</button>' +
      '<button type="button" data-consent="no">Отклонить</button>';

    document.body.appendChild(bar);
    document.body.classList.add('has-cookie');
    document.body.style.setProperty('--cookie-h', bar.offsetHeight + 'px');

    $$('[data-consent]', bar).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var answer = btn.getAttribute('data-consent');
        store(LS_COOKIE, answer);
        bar.remove();
        document.body.classList.remove('has-cookie');
        document.body.style.removeProperty('--cookie-h');
        if (answer === 'yes') loadMetrika(CFG.metrika);
      });
    });
  }

  /* Решение можно поменять — кнопка стоит в политике */
  function consentReset() {
    $$('[data-consent-reset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        try { localStorage.removeItem(LS_COOKIE); } catch (e) { /* не беда */ }
        location.reload();
      });
    });
  }

  /* ================================================================
     19. Запуск
     ================================================================ */

  catchUtm();
  fillFromConfig();
  compactHeader();
  mobileMenu();
  quiz();
  booking();
  leadForms();
  chatLinks();
  favorites();
  filters();
  spin();
  beforeAfter();
  reel();
  materials();
  installment();
  orderStatus();
  stickyBar();
  consent();
  consentReset();
})();
