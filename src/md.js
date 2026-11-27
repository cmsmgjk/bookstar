// 동화 원고에 필요한 만큼만 지원하는 작은 마크다운 변환기.
// 문단, # 소제목, --- 장면 전환, ![설명](그림주소), **굵게**, *기울임*

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');

export function renderMarkdown(src) {
  return String(src ?? '')
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const b = block.trim();
      if (!b) return '';
      if (/^-{3,}$/.test(b)) return '<div class="scene-break" aria-hidden="true">✦</div>';
      const h = b.match(/^#{1,3}\s+(.*)$/);
      if (h) return `<h3>${inline(h[1])}</h3>`;
      // [그림] 설명 → 아직 그림이 없는 삽화 자리
      const pic = b.match(/^\[그림\]\s*(.*)$/s);
      if (pic) {
        return `<figure class="pic-slot"><span aria-hidden="true">🎨</span><figcaption>${inline(pic[1])}</figcaption></figure>`;
      }
      // > 로 시작하는 줄들 → 편지·쪽지 상자
      if (/^>/.test(b)) {
        const paras = b
          .split('\n')
          .map((l) => l.replace(/^>\s?/, ''))
          .join('\n')
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean);
        // 여러 문단 끝의 짧은 한 줄(예: "린")은 편지 서명으로 보고 오른쪽에 붙인다.
        const last = paras[paras.length - 1];
        const signed = paras.length > 1 && last.length <= 8 && !last.includes('\n');
        const inner = paras
          .map((p, i) => `<p${signed && i === paras.length - 1 ? ' class="sign"' : ''}>${inline(p).replace(/\n/g, '<br />')}</p>`)
          .join('');
        return `<blockquote class="letter">${inner}</blockquote>`;
      }
      const img = b.match(/^!\[(.*?)\]\((\S+?)\)$/);
      if (img && /^(https?:\/\/|\/)/.test(img[2])) {
        return `<figure><img src="${esc(img[2])}" alt="${esc(img[1])}" decoding="async" /></figure>`;
      }
      return `<p>${inline(b).replace(/\n/g, '<br />')}</p>`;
    })
    .join('\n');
}
