import { defineConfig } from 'vite';

// GitHub Pages는 https://<계정>.github.io/<저장소>/ 아래에서 열리므로 모든 경로를 상대 경로로 만든다.
export default defineConfig({
  base: './',
});
