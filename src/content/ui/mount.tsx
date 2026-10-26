import { render } from 'preact';
import type { AppDeps } from '../deps';
import { Root } from './Root';
import css from './panel.css?inline';

// 面板放在 Shadow DOM 里，和抖音页面的样式互不影响
export function mountPanel(deps: AppDeps): void {
  const host = document.createElement('div');
  host.id = 'dyfm-root';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const container = document.createElement('div');
  shadow.append(style, container);
  render(<Root deps={deps} />, container);
}
