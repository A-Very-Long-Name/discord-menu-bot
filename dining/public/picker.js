import { campuses } from './schools.js';

export function schoolPicker(current, choose) {
  const panel = document.getElementById('campus-panel');
  const list = document.getElementById('campus-list');
  const button = document.getElementById('campus-button');
  const options = campuses.map(campus => {
    const option = document.createElement('button');
    option.type = 'button';
    option.tabIndex = -1;
    option.setAttribute('role', 'option');
    const label = document.createElement('span');
    label.textContent = campus.name;
    const note = document.createElement('small');
    note.textContent = campus.hall;
    label.append(note);
    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'icon');
    check.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(check.namespaceURI, 'use');
    path.setAttribute('href', '/icons.svg#check');
    check.append(path);
    option.append(label, check);
    option.onclick = () => { close(true); choose(campus); };
    list.append(option);
    return option;
  });

  let active;
  function update(campus) {
    active = campuses.indexOf(campus);
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === active)));
    button.toggleAttribute('data-long', (campus.compact ?? campus.title).length > 4);
    button.title = 'Choose school · ' + campus.name;
    button.setAttribute('aria-label', button.title);
    document.getElementById('school-title').textContent = campus.title;
    document.getElementById('school-compact').textContent = campus.compact ?? campus.title;
  }
  function close(restoreFocus) {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({preventScroll:true});
  }
  function open() {
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    options[active].focus({preventScroll:true});
    options[active].scrollIntoView({block:'nearest'});
  }
  button.onclick = () => panel.hidden ? open() : close(true);
  button.onkeydown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open();
    }
  };
  list.onkeydown = event => {
    const i = options.indexOf(document.activeElement);
    const next = { ArrowDown:i + 1, ArrowUp:i - 1, Home:0, End:options.length - 1 }[event.key];
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (typeof next === 'number') {
      event.preventDefault();
      options[(next + options.length) % options.length].focus();
    } else if (/^[a-z]$/i.test(event.key)) {
      const start = i + 1;
      const repeated = [...campuses, ...campuses].slice(start);
      const pos = repeated.findIndex(item => item.name.replace(/^The /, '').toLowerCase().startsWith(event.key.toLowerCase()));
      if (pos >= 0) options[(start + pos) % campuses.length].focus();
    }
  };
  for (const type of ['pointerdown', 'focusin']) document.addEventListener(type, event => {
    if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target)) close(false);
  });
  update(current);
  return update;
}
