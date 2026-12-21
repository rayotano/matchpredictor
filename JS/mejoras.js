/* Mejoras de uso: botones − / + en los marcadores y aviso de conexión */
(() => {
  document.querySelectorAll('.score-input-group input[type=number]').forEach(campo => {
    const fila = document.createElement('div');
    fila.className = 'paso';
    [[-1, '−', 'Restar uno'], [1, '+', 'Sumar uno']].forEach(([d, texto, nombre]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.setAttribute('aria-label', nombre);
      b.onclick = () => {
        const min = Number(campo.min || 0), max = Number(campo.max || 999);
        campo.value = Math.min(max, Math.max(min, (parseInt(campo.value, 10) || 0) + d));
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        campo.dispatchEvent(new Event('change', { bubbles: true }));
      };
      fila.appendChild(b);
    });
    campo.inputMode = 'numeric';
    campo.addEventListener('focus', () => campo.select());
    campo.after(fila);
  });

  const aviso = document.createElement('div');
  aviso.className = 'aviso-red';
  aviso.setAttribute('role', 'status');
  aviso.textContent = 'Sin conexión. No podrás guardar hasta que vuelva.';
  aviso.hidden = navigator.onLine;
  document.body.appendChild(aviso);
  addEventListener('offline', () => { aviso.hidden = false; });
  addEventListener('online', () => {
    aviso.hidden = true;
    document.dispatchEvent(new Event('visibilitychange')); // recarga los datos
  });
})();
