import './maintenance.css';

const root = document.getElementById('root');
if (root) {
  const main = document.createElement('main');
  main.className = 'maintenance';
  const message = document.createElement('p');
  message.className = 'maintenance__message';
  message.textContent = 'Site temporariamente indisponível. Tente novamente mais tarde.';
  main.append(message);
  root.replaceChildren(main);
}
