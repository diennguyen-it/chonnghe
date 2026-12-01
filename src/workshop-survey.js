(function (root) {
  const { escape, integer, percentText } = root.CareerCharts;
  const names = { before: 'Trước thực nghiệm', after: 'Sau thực nghiệm' };
  const phases = ['before', 'after'];
  const metrics = [
    ['decided', 'Đã xác định ngành, nghề'],
    ['verify', 'Ưu tiên kiểm chứng'],
    ['backup', 'Có phương án dự phòng']
  ];
  const colors = ['#256b95', '#c35436'];

  async function request(path, payload) {
    const { url, key } = root.CareerBackend;
    const headers = { apikey: key };
    const options = { headers, signal: AbortSignal.timeout(12000) };
    if (payload) {
      Object.assign(headers, { 'Content-Type': 'application/json', Prefer: 'return=minimal' });
      Object.assign(options, { method: 'POST', body: JSON.stringify(payload) });
    }
    const result = await fetch(url + '/rest/v1/' + path, options);
    if (payload && result.status === 409) {
      const error = await result.json();
      if (error.code === '23505') return;
    }
    if (!result.ok) throw new Error('Không thể kết nối dữ liệu khảo sát.');
    return payload ? undefined : result.json();
  }

  function chart(rows) {
    const bottom = 227;
    const height = 180;
    let drawing = '';
    for (let tick = 0; tick <= 100; tick += 20) {
      const y = bottom - height * tick / 100;
      drawing += `<line x1="52" x2="640" y1="${y}" y2="${y}" stroke="#d6e1e9"/><text x="44" y="${y+4}" text-anchor="end">${tick}%</text>`;
    }
    metrics.forEach(([metric, label], index) => {
      const center = 151 + 195 * index;
      rows.forEach((row, series) => {
        const count = row[metric];
        const n = row[metric + '_n'];
        if (!n) return;
        const size = count / n * height;
        const x = center + (series ? 24 : -24);
        drawing += `<rect x="${x-18}" y="${bottom-size}" width="36" height="${size}" fill="${colors[series]}"/>
          <text x="${x}" y="${bottom-size-7}" text-anchor="middle" font-weight="700">${percentText(count, n)}</text>`;
      });
      drawing += `<text x="${center}" y="250" text-anchor="middle">${escape(label)}</text>`;
    });
    const table = metrics.map(([metric, label]) =>
      `<tr><th scope="row">${escape(label)}</th>${rows.map(row => {
        const count = row[metric], n = row[metric + '_n'];
        return `<td>${n ? integer(count) + '/' + integer(n) + ' (' + percentText(count, n) + ')' : '—'}</td>`;
      }).join('')}</tr>`).join('');
    return `<div class="workshop-chart"><svg viewBox="0 0 660 268" role="img" aria-label="Biểu đồ cột nhóm của ba chỉ tiêu trước và sau thực nghiệm" font-size="13" fill="#183153">${drawing}</svg></div>
      <div class="workshop-chart-key">${phases.map((phase, i) => `<span><i style="background:${colors[i]}" aria-hidden="true"></i>${names[phase]}</span>`).join('')}</div>
      <table class="workshop-table"><thead><tr><th scope="col">Chỉ tiêu</th><th scope="col">Trước</th><th scope="col">Sau</th></tr></thead><tbody>${table}</tbody></table>`;
  }

  function renderDashboard(container) {
    container.innerHTML = `<section class="container section-page workshop-dashboard">
      <div class="stats-heading"><div><h1>Thống kê khảo sát trước và sau</h1>
      <p class="muted">Tổng hợp từ phiếu khảo sát đã nhập và phiếu gửi trên website.</p></div></div>
      <div class="workshop-actions">
        <a class="button primary" href="#survey-before">Khảo sát trước</a>
        <a class="button secondary" href="#survey-after">Khảo sát sau</a>
        <a class="button secondary" href="bao-cao/bao-cao-khao-sat.html">Báo cáo hai đợt từ Excel</a>
      </div>
      <div data-workshop-totals><p role="status">Đang tải số liệu khảo sát…</p></div>
    </section><div data-website-stats></div>`;
    const totals = container.querySelector('[data-workshop-totals]');
    root.CareerAnalytics.renderDashboard(container.querySelector('[data-website-stats]'));
    request('workshop_survey_totals?select=phase,responses,decided,decided_n,verify,verify_n,backup,backup_n')
      .then(data => {
        const rows = phases.map(phase => data.find(row => row.phase === phase) || { responses: 0 });
        const counts = [rows[0].responses + rows[1].responses, ...rows.map(row => row.responses)];
        const labels = ['Tổng lượt khảo sát', ...phases.map(phase => names[phase])];
        totals.innerHTML = `<div class="stats-grid survey-overview workshop-totals">${labels.map((label, index) =>
          `<div class="stat-card"><p>${label}</p><strong>${integer(counts[index])}</strong></div>`).join('')}</div>
          <section class="chart-panel"><h2>Ba chỉ tiêu về lựa chọn ngành, nghề</h2>${chart(rows)}</section>`;
      }).catch(() => { totals.innerHTML = '<p role="alert">Chưa tải được số liệu trước và sau. Vui lòng tải lại trang.</p>'; });
  }

  function input(field) {
    const { key, kind, limit, required, options, multiline, other } = field;
    const label = escape(field.statement || field.prompt);
    const id = 'workshop-' + key;
    const needed = required ? ' required' : '';
    if (kind === 'text') {
      const content = multiline
        ? `<textarea id="${id}" name="${key}" maxlength="${limit}" rows="4"${needed}></textarea>`
        : `<input id="${id}" name="${key}" type="text" maxlength="${limit}" autocomplete="name"${needed}>`;
      return `<div class="workshop-field"><label for="${id}">${label}</label>${content}</div>`;
    }
    if (kind === 'multiple') {
      return `<fieldset class="workshop-field workshop-multiple"><legend>${label}</legend>${options.map(option =>
        `<label><input name="${key}" type="checkbox" value="${escape(option)}"> ${escape(option)}</label>`).join('')}
        ${otherInput(other)}</fieldset>`;
    }
    return `<div class="workshop-field"><label for="${id}">${label}</label>
      <select id="${id}" name="${key}"${needed}><option value="">Chọn câu trả lời</option>${options.map(option =>
        `<option value="${escape(option)}">${escape(option)}</option>`).join('')}</select>${otherInput(other)}</div>`;
  }

  function otherInput(key) {
    if (!key) return '';
    return `<label class="workshop-other" hidden>Ghi rõ phương án khác
      <input type="text" name="${key}" maxlength="500" disabled></label>`;
  }

  function bindField(form, field) {
    const inputs = [...form.querySelectorAll(`[name="${field.key}"]`)];
    const first = inputs[0];
    const other = field.other && form.elements.namedItem(field.other);
    function validate() {
      let selected;
      if (field.kind === 'multiple') {
        selected = inputs.filter(control => control.checked).map(control => control.value);
        const invalid = !selected.length ? 'Vui lòng chọn ít nhất một phương án.'
          : selected.length > field.limit ? `Chỉ chọn tối đa ${field.limit} phương án.`
          : selected.length > 1 && selected.includes('Không gặp khó khăn đáng kể.') ? 'Hãy chọn riêng phương án “Không gặp khó khăn đáng kể”.' : '';
        first.setCustomValidity(invalid);
      } else {
        selected = [first.value];
      }
      if (other) {
        other.disabled = !selected.includes('Khác');
        other.required = !other.disabled;
        other.closest('label').hidden = other.disabled;
        other.setCustomValidity(other.required && !other.value.trim() ? 'Vui lòng ghi rõ phương án khác.' : '');
      }
      if (field.kind === 'text') {
        first.setCustomValidity(field.required && !first.value.trim() ? 'Vui lòng điền mục này.' : '');
      }
    }
    inputs.forEach(control => control.addEventListener('input', validate));
    if (other) other.addEventListener('input', validate);
    validate();
  }

  function sections(fields) {
    const groups = new Map();
    for (const field of fields) {
      if (!groups.has(field.section)) groups.set(field.section, new Map());
      const group = groups.get(field.section);
      if (!group.has(field.prompt)) group.set(field.prompt, []);
      group.get(field.prompt).push(field);
    }
    return [...groups].map(([section, prompts]) =>
      `<section class="chart-panel workshop-form-section"><h2>${escape(section)}</h2>
        ${[...prompts].map(([prompt, items]) => items[0].statement
          ? `<fieldset class="workshop-matrix"><legend>${escape(prompt)}</legend>
             ${items.map(input).join('')}</fieldset>`
          : items.map(input).join('')).join('')}</section>`).join('');
  }

  async function renderForm(container, phase) {
    container.innerHTML = `<section class="container narrow section-page workshop-survey">
      <h1>Khảo sát ${names[phase].toLowerCase()}</h1>
      <p>Họ tên, lớp, trường và câu trả lời được lưu trong cơ sở dữ liệu. Trang thống kê công khai hiển thị số liệu tổng hợp.</p>
      <div class="workshop-actions"><a href="#stats">Xem thống kê</a><a href="#survey-${phase === 'before' ? 'after' : 'before'}">${phase === 'before' ? 'Mở phiếu sau thực nghiệm' : 'Mở phiếu trước thực nghiệm'}</a></div>
      <div data-workshop-form><p role="status">Đang tải biểu mẫu…</p></div></section>`;
    const target = container.querySelector('[data-workshop-form]');
    try {
      const data = await request('workshop_survey_forms?select=definition&phase=eq.' + phase);
      if (!data.length) throw new Error('Chưa có biểu mẫu.');
      if (!target.isConnected) return;
      const fields = data[0].definition.filter(field => field.kind !== 'timestamp' && !field.for_key);
      target.innerHTML = `<form>${sections(fields)}<div class="workshop-actions">
        <button class="button primary" type="submit">Gửi phiếu khảo sát</button><p role="status"></p>
        </div></form>`;
      const form = target.querySelector('form');
      fields.forEach(field => bindField(form, field));
      const button = form.querySelector('button');
      const status = form.querySelector('[role="status"]');
      const id = crypto.randomUUID();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (button.disabled) return;
        const values = new FormData(form);
        const payload = {};
        for (const field of fields) {
          payload[field.key] = field.kind === 'multiple' ? values.getAll(field.key) : values.get(field.key).trim();
          if (field.other && values.has(field.other)) payload[field.other] = values.get(field.other).trim();
        }
        button.disabled = true;
        status.textContent = 'Đang gửi phiếu…';
        try {
          await request('workshop_survey_responses', { id, phase, fields: payload });
          target.innerHTML = '<div class="chart-panel" tabindex="-1"><h2>Đã gửi phiếu khảo sát</h2><a href="#stats">Xem thống kê khảo sát</a></div>';
          target.firstElementChild.focus();
        } catch {
          status.textContent = 'Chưa xác nhận được phiếu. Vui lòng thử gửi lại.';
          button.disabled = false;
        }
      });
    } catch {
      target.innerHTML = '<p role="alert">Chưa tải được biểu mẫu. Vui lòng tải lại trang.</p>';
    }
  }

  root.WorkshopSurvey = { renderDashboard, renderForm };
})(window);

