import { render } from 'preact';
import type { ZhihuDeps } from '../deps';
import { Root } from './Root';
import css from './panel.css?inline';

// 面板放在 Shadow DOM 里，和知乎页面的样式互不影响
export function mountPanel(deps: ZhihuDeps, opts: { open: boolean }): void {
  const host = document.createElement('div');
  host.id = 'dyfm-zhihu-root';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const container = document.createElement('div');
  shadow.append(style, container);
  render(<Root deps={deps} initiallyOpen={opts.open} />, container);
}
