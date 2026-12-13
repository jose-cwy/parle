import { Head, Html, Main, NextScript } from 'next/document'
import { THEME_STORAGE_KEY } from '../lib/theme'

const themeBootstrapScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');var resolved='dark';if(t==='light')resolved='light';else if(t==='dark')resolved='dark';else if(t==='system'){resolved=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches)?'light':'dark'}document.documentElement.dataset.theme=resolved;document.documentElement.style.colorScheme=resolved}catch(e){}})();`

export default function Document() {
  return (
    <Html lang="en" data-theme="dark">
      <Head />
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
