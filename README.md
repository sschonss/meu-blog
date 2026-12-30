# Meu Blog

Blog pessoal do Luiz Schons, em inglês e português, publicado em **[luizschons.com](https://luizschons.com)**.

Feito com [Hugo](https://gohugo.io) e o tema [Hextra](https://github.com/imfing/hextra), com layouts próprios, e publicado no GitHub Pages.

## Como funciona

```
push na main / todo dia 07:17 (BRT) / execução manual
        │
        ▼
GitHub Actions (.github/workflows/hugo.yml)
  1. busca o JSON do Sessionize          → data/sessionize.json
  2. gera favicons e foto de backup      → static/
  3. hugo --minify                       → public/
  4. publica no GitHub Pages
```

O site é estático. Os únicos dados externos vêm do Sessionize. Eles são lidos na hora do build e de novo no navegador de quem abre a página, então o site fica sempre atualizado sem precisar de commits automáticos.

## Idiomas

- O inglês é o idioma padrão, em `/`, e o português fica em `/pt-br/`. A configuração está em `hugo.toml`.
- Cada página tem duas versões: `arquivo.md` (EN) e `arquivo.pt-br.md` (PT).
- Os textos fixos dos layouts ficam em `i18n/en.yaml` e `i18n/pt-br.yaml`.
- As datas aparecem com o mês no idioma da página, por exemplo `16 Sep 2026` e `16 set 2026`. Isso é feito em `layouts/_partials/post-date.html`.

## Artigos

Os artigos ficam em `content/posts/`. Para publicar um novo, crie um Markdown com front matter:

```markdown
---
title: 'Meu artigo'
date: 2026-10-01
series: ['AI-Friendly Architecture']   # opcional
tags: ['Architecture', 'AI']           # temas; no PT use os nomes em português
translationKey: meu-artigo             # liga a versão EN com a PT
draft: false
---
```

- **Tradução:** crie `meu-artigo.pt-br.md` com o mesmo `translationKey` e a **mesma data** do original. Assim a tradução aparece no lugar certo da lista, e não como artigo novo. Todos os artigos existem nos dois idiomas.
- **Nomes de arquivo:** o nome vira a URL, então use só o título em minúsculas e com hífens, sem números ou hashes (`tabelas-hash.pt-br.md` → `/pt-br/posts/tabelas-hash/`). A versão em inglês pode ter outro nome (`hash-tables.md`); o que liga as duas é o `translationKey`.
- **Séries:** são uma taxonomia (`series`) e ganham páginas próprias em `/series/`.
- **Temas (tags):** a taxonomia `tags` gera `/tags/` e `/pt-br/tags/`, com uma página por tema. Os temas também aparecem como filtros no topo da lista de artigos e em cada artigo. Use os mesmos nomes de tema em todos os artigos de cada idioma (`Architecture` / `Arquitetura`, `AI` / `IA`, `Algorithms` / `Algoritmos`...).
- **Imagens:** ficam em `static/images/posts/<slug>/`. Sempre preencha o `alt` com uma descrição curta, no idioma do artigo. Depois de adicionar imagens, rode `python3 scripts/optimize_images.py`: ele converte PNG/JPG para WebP (até 1600px de largura), atualiza as referências nos artigos e marca as imagens para carregar só quando a pessoa chega nelas (`loading="lazy"`, com largura e altura para a página não pular). A checagem automática acusa PNG/JPG acima de 300 KB. Tabelas vão como tabela HTML ou Markdown, não como imagem.
- **Código:** use blocos cercados com a linguagem (```` ```php ````). O Hugo colore o código no build e o Hextra põe o botão de copiar. Os artigos antigos, que vieram do Hashnode/Medium com o código em `<p>` e `<pre>`, já foram convertidos para esse formato.
- **URLs antigas:** endereços antigos são redirecionados por páginas fixas em `static/`, que não dependem da versão do Hugo (as versões novas colocam os `aliases` de páginas PT dentro de `/pt-br/`). Os artigos que vieram do Hashnode tinham um hash no fim do slug (`quicksort-33f8e917ab6c`). Cada slug antigo tem redirect em `static/<slug>/`, `static/posts/<slug>/` e `static/pt-br/posts/<slug>/`, apontando para o endereço novo. Para renomear um artigo, crie as mesmas três páginas. Páginas inexistentes caem no `404.html`, que leva para a home.

Cada artigo ganha automaticamente:

- **Índice ("Neste artigo"):** gerado no navegador a partir dos títulos `h2`/`h3`, quando há 3 ou mais (`assets/js/article.js`). Fica fixo na lateral em telas largas e recolhível no topo em telas menores.
- **Bloco da série:** mostra "Parte N de M" com todas as partes em ordem. O nome da série precisa ser idêntico em todos os artigos de cada idioma.
- **Leia também:** até 3 artigos relacionados, escolhidos pelo Hugo a partir dos temas em comum, depois da série e da data (bloco `[related]` em `hugo.toml`).
- **Comentários:** feitos com o [giscus](https://giscus.app), que guarda cada conversa como uma Discussion deste repositório. As versões EN e PT de um artigo dividem a mesma conversa (a chave é o `translationKey`). A configuração fica em `[params.giscus]` no `hugo.toml` e o bloco em `layouts/_partials/comments.html`; ele só aparece quando o `categoryId` está preenchido.
- **Anterior / próximo:** outros artigos do mesmo idioma, por data.
- **Compartilhar:** LinkedIn, WhatsApp, X e "copiar link" logo depois do texto (`layouts/_partials/article-share.html`), com os cliques contados no Umami como `share`.
- **"Essa ideia virou palestra":** quando o artigo está ligado a uma palestra do Sessionize (veja abaixo), aparece um bloco com link para ela.
- **Sugerir correção:** link no rodapé que abre o arquivo do artigo para edição no GitHub.
- **Link em cada título:** ao passar o mouse num título aparece um `#`; clicar leva à seção e copia o link dela.
- **Barra de progresso e imagem ampliável:** uma linha fina no topo acompanha a leitura, e clicar numa imagem abre ela em tela cheia (`assets/js/article.js`).
- **Link para a tradução:** "Read in English" / "Ler em português", quando existe a outra versão.

> `scripts/sync_hashnode.py` foi usado para importar os artigos antigos do Hashnode. Ele não roda no deploy.

## Palestras e integração com o Sessionize

A página de palestras (`/speakers/` e `/pt-br/speakers/`) é montada a partir do perfil público do Sessionize:

- API: `https://sessionize.com/api/speaker/json/2n3e2etaad`
- Perfil: https://sessionize.com/sschonss/

**Para atualizar, basta editar o Sessionize.** Eventos, palestras, tagline e foto aparecem no blog sozinhos.

| O quê | Como atualiza | Quando |
| --- | --- | --- |
| Eventos, palestras, números, tagline | O navegador busca o JSON ao abrir a página (`assets/js/talks.js`) | Na hora (o Sessionize faz cache de ~4 min) |
| Versão base da página (SEO, sem JS) | `scripts/sync_sessionize.py` no deploy grava `data/sessionize.json` | A cada deploy, pelo menos 1x por dia |
| Foto na home e nas palestras | Usa o `photoUrl` do Sessionize (`assets/js/sessionize-photo.js` na home) | Na hora |
| Favicon, ícones do celular e foto das imagens de prévia | `scripts/build_favicons.py` gera a partir da foto do Sessionize | A cada deploy |

A página separa os eventos assim:

- **Próximos e em andamento:** eventos cuja data de fim é hoje ou depois.
- **Palestras:** os resumos cadastrados no Sessionize.
- **Eventos em que palestrei:** os passados, agrupados por ano.
- **Organizador / Organizer:** eventos em que eu organizei e não palestrei.

O Sessionize não distingue palestrante de organizador. Essa separação fica em `data/sessionize_overrides.yaml`, na lista `organizer`, pelo id do evento. `scripts/sync_sessionize.py` tira esses ids de `events` e guarda em `organized`, então o sync diário não os devolve como palestra. A página de palestras, o mapa, os números, o formulário de feedback e o bloco "Onde me encontrar" usam só `events`. O navegador, ao buscar a API de novo, ignora os mesmos ids.

As datas e as cidades são traduzidas, por exemplo `19–24 out 2026 · Maringá, Brasil`. Eventos que duram o ano todo aparecem como "Ao longo de 2026".

A **bio** do topo não vem do Sessionize. Ela fica em `content/speakers/_index.md` (EN) e `_index.pt-br.md` (PT), porque o Sessionize só tem a bio em inglês.

### Se o Sessionize estiver fora

- **No navegador:** a página continua mostrando a última versão gerada no deploy, com um aviso e o link para o perfil do Sessionize.
- **Foto:** se a imagem do Sessionize não carregar, entra o backup `static/images/profile-fallback.jpg`, que é atualizado a cada deploy.
- **No deploy:** os scripts falham sem quebrar o build, e ficam valendo os arquivos já commitados (`data/sessionize.json`, favicons e foto de backup).

### Avaliação das palestras

A página `/feedback/` (`/pt-br/feedback/`) recebe avaliações das palestras: palestra, evento, nota de 1 a 5 e dois campos de texto. Não tem login, e as respostas vão para um Google Form ("Avaliação de palestras", na minha conta do Google), então só eu vejo. O formulário do blog manda direto para o Google Form, e os ids ficam em `[params.feedback]` no `hugo.toml`. Se o `form` ficar vazio, a página mostra "em breve".

Um link com `?t=<id da sessão>&e=<id do evento>` já deixa a palestra e o evento escolhidos, por exemplo `https://luizschons.com/pt-br/feedback/?t=187694&e=1019926`. É esse link que vai no QR code do último slide. Os ids estão em `data/sessionize.json`. Eventos de `manual_events` em `data/sessionize_overrides.yaml` que têm `id` também aparecem no formulário, mesmo antes da data, por exemplo `https://luizschons.com/feedback/?t=187694&e=conf42-devops-2027`. Se uma pergunta do Google Form mudar, os números `entry` mudam também: pegue os novos num link pré-preenchido do formulário.

## SEO e prévias de link

- **Imagem de prévia (`og:image`):** cada página ganha uma imagem 1200×630 gerada pelo Hugo no build (`layouts/_partials/og-image.html`). Ela traz o título, a série, sua foto do Sessionize e o seu nome, e é usada no LinkedIn, no WhatsApp e no X (`summary_large_image`). A foto vem de `assets/images/profile.jpg`, que o deploy atualiza a partir do Sessionize.
- **`hreflang`:** liga as versões EN e PT da mesma página, com `x-default` em inglês (`layouts/_partials/custom/head-end.html`).
- **JSON-LD:** `BlogPosting` nos artigos, `WebSite` + `Person` na home e `ProfilePage` nas palestras.

## Analytics

As visitas são medidas com o [Umami](https://cloud.umami.is), que não usa cookies e por isso dispensa banner de consentimento. O script fica em `layouts/_partials/custom/head-end.html`. Ele só entra no build de produção e só conta acessos em `luizschons.com`, então `hugo server` e previews locais não sujam os números. O atributo `data-performance="true"` liga a coleta de Core Web Vitals (aba Performance do Umami).

Cliques são enviados como eventos do Umami por `assets/js/site.js`, que reconhece os links sozinho (inclusive nos cards de palestra desenhados no navegador):

| Evento | Quando | Propriedades |
| --- | --- | --- |
| `talk-click` | Clique num card de palestra | `talk` |
| `event-click` | Clique num evento | `event` |
| `sessionize-profile` | Link do perfil no Sessionize | — |
| `social-click` | LinkedIn, GitHub ou RSS | `network` |
| `translation-click` | Troca de idioma | `via` (`article`, `menu`, `suggest`), `to` |
| `series-click` / `pager-click` | Navegação entre artigos | `to`, `dir` |
| `outbound` | Qualquer outro link externo | `host`, `url` |
| `lang-suggest-shown` / `lang-suggest-dismiss` | Aviso de idioma exibido ou fechado | `to` |

Links para fora do blog abrem em nova aba (também em `site.js`), para quem está lendo não perder a página; links internos continuam na mesma aba. Todos levam `from` com a página de origem. Para um link específico, `data-track="nome"` e `data-track-chave="valor"` no `<a>` sobrescrevem a detecção automática.

### Palestras ligadas a artigos

`data/talk_articles.yaml` liga cada palestra do Sessionize (pelo id da sessão) a artigos do blog, pelo `translationKey`, ou a uma série inteira (`series_from`). Na página de palestras, cada card ganha "Leia mais no blog" com esses artigos; nos artigos, aparece "Essa ideia virou palestra". Para uma palestra nova, basta acrescentar o id dela no arquivo (o id está no JSON do Sessionize, em `data/sessionize.json`).

### Mapa das palestras

A página de palestras mostra "Onde já palestrei": um mapa do Brasil em SVG estático, com um ponto por cidade dos eventos que já passaram (ponto maior para mais eventos) e, ao lado, a mesma lista em texto. Não usa tiles, scripts nem serviços de fora, então não rastreia ninguém e funciona sem JS.

- As cidades vêm do campo `location` de cada evento em `data/sessionize.json` (por exemplo `Maringá, Brazil`).
- As coordenadas ficam em `data/talk_locations.yaml`, com a chave igual ao texto do Sessionize. Evento novo numa cidade que já está no arquivo entra no mapa sozinho no próximo deploy.
- Cidade nova: acrescente uma entrada (nome, UF, `lat`, `lon` e `label: left` ou `right`). Até lá o evento aparece só na lista, e o build mostra um aviso com o nome da cidade.
- Eventos sem cidade no Sessionize (online, vários lugares) ficam na lista, em "Online ou sem cidade informada".
- O contorno do mapa é `data/brazil_map.json`, gerado por `scripts/build_brazil_map.py` a partir do Natural Earth (domínio público). Só precisa rodar de novo para mudar o desenho.

### Onde me encontrar

A home mostra os próximos eventos do Sessionize (até 3), sem os que duram o ano todo. A lista vem do build e é atualizada no navegador junto com a foto (`assets/js/sessionize-photo.js`); quando não há evento futuro, o bloco some.

## Livros

A aba **Livros** (`/pt-br/books/`) / **Books** (`/books/`) lista livros que recomendo. Tudo vem de `data/books.yaml`; a página em si fica em `layouts/books/list.html` e o texto do topo em `content/books/_index.md` (EN) e `_index.pt-br.md` (PT).

Cada livro tem `title` (original), `title_pt` (edição brasileira, opcional), `authors`, `links` (rótulo em PT e EN mais a URL), `note_pt`/`note_en` (uma frase sobre o livro), `tags` (cada uma com `pt` e `en`) e `cover` (opcional, só imagem própria em `static/`). O formato está comentado no topo do arquivo. Os links da Amazon usam a forma curta `/dp/<ASIN>`, sem tag de afiliado. Se a lista ficar vazia (`books: []`), a página mostra uma mensagem de "ainda não há livros" em vez de quebrar.

## Para agentes de IA

- `/llms.txt` (e `/pt-br/llms.txt`) segue o formato do [llmstxt.org](https://llmstxt.org): descreve o blog e lista todos os artigos dos dois idiomas, com link para a versão em Markdown.
- Cada artigo tem uma versão em Markdown ao lado da página, por exemplo `/posts/quicksort.md`, anunciada no `<head>` com `<link rel="alternate" type="text/markdown">`. O template (`layouts/posts/page.markdown.md`) converte o HTML dos artigos antigos para Markdown, sem mexer nos blocos de código.

## Aviso de idioma

Páginas com tradução trazem um aviso escondido (`layouts/_partials/lang-suggest.html`). O `site.js` só o mostra quando o idioma preferido do navegador, entre português e inglês, é o da outra versão. Ele some de vez quando a pessoa fecha o aviso ou troca de idioma por conta própria, o que fica guardado no `localStorage`. Não há redirecionamento automático, para não atrapalhar o Google nem quem prefere o outro idioma.

## Estrutura

```
config/preview/     ajustes do ambiente de prévia (Vercel)
content/            artigos, palestras, contato (EN + PT)
data/               sessionize.json (cópia dos dados do Sessionize), sessionize_overrides.yaml (eventos como organizador), talk_locations.yaml e brazil_map.json (mapa das palestras), books.yaml (livros recomendados)
layouts/            layouts próprios (home, posts, séries, temas, palestras, contato, 404)
  _partials/        datas, eventos, linha de artigo, comentários, favicons, imagem de prévia, SEO
assets/css/         custom.css (estilos do site)
assets/js/          talks.js, sessionize-photo.js, article.js, site.js
assets/og/          fontes Inter, fundo e máscara das imagens de prévia
assets/images/      profile.jpg (foto usada nas imagens de prévia)
i18n/               textos em EN e PT
scripts/            sync_sessionize.py, build_favicons.py, check_site.py, optimize_images.py, send_newsletter.py, sync_hashnode.py
static/             favicons, imagens, site.webmanifest
themes/hextra/      tema (submódulo git)
vercel.json         prévias de PR na Vercel (sem deploy de produção)
```

O menu de celular (hambúrguer) usa a barra lateral do Hextra. Por isso todo layout próprio inclui `{{ partial "sidebar.html" ... }}`, que fica escondida no desktop.

## Newsletter

A newsletter usa o [Buttondown](https://buttondown.com) (usuário `schons`, configurado em `[params.newsletter]` no `hugo.toml`). O plano grátis vai até 100 inscritos.

- **Inscrição:** a caixa "Receba os novos artigos por e-mail" aparece no fim dos artigos e na home (`layouts/_partials/newsletter.html`). O formulário vai direto para o Buttondown, sem chave, e o Buttondown pede confirmação por e-mail. As inscrições são contadas no Umami como `newsletter-subscribe`.
- **Envio:** depois de publicar o site, o deploy roda `scripts/send_newsletter.py`. Para cada artigo publicado nos últimos 2 dias, ele cria um e-mail no Buttondown com as duas versões (português primeiro, inglês embaixo), usando o secret `BUTTONDOWN_API_KEY`. Se já existe um e-mail com o mesmo assunto, não cria de novo. Com artigos agendados, o e-mail sai na manhã em que o artigo é publicado.
- **Envio direto ou rascunho:** com `NEWSLETTER_MODE: send` no `.github/workflows/hugo.yml` (o padrão atual), o e-mail é enviado sozinho. Trocando para `draft`, ele fica como rascunho no Buttondown para você revisar e enviar.

## Agendando artigos

Para publicar um artigo num dia específico, coloque a data futura no front matter (`date: 2026-10-20`, sem hora) e faça o push normalmente. O Hugo deixa artigos com data futura fora do site, do RSS, do sitemap e do `llms.txt` (`buildFuture = false`, com `timeZone = 'America/Sao_Paulo'`), e o deploy diário das 07:17 publica o artigo na manhã daquele dia. Lembre de dar a mesma data às duas versões.

Para ver o que está agendado: `hugo list future`. Para visualizar um artigo agendado localmente: `hugo server --buildFuture`.

## Checagens automáticas

A cada push, o workflow `.github/workflows/check.yml` roda `scripts/check_site.py`, que falha quando encontra:

- artigo sem versão no outro idioma (mesmo `translationKey`), a não ser que tenha `translation: false`;
- tradução com data diferente do original;
- artigo sem `title`, `date` ou `tags`;
- nome de arquivo terminando em hash, como os que vieram do Hashnode;
- imagem que não existe em `static/` ou sem `alt`;
- link interno, imagem, script ou redirect que aponta para uma página que não existe (verificado no site gerado).

Também falha com imagem PNG ou JPG acima de 300 KB em `static/images/posts/` (rode `python3 scripts/optimize_images.py`).

Essa checagem faz parte dos testes do pipeline abaixo e bloqueia o deploy. Para rodar localmente: `python3 scripts/check_site.py content`, depois `hugo` e `python3 scripts/check_site.py links`.

## Testes do pipeline

O deploy (`hugo.yml`) chama o `check.yml` antes de publicar, em todo push na `main`, no disparo manual e no cron diário. Se um check que bloqueia falhar, o site não é publicado e o commit ganha um X vermelho. O `check.yml` também roda em push de outros branches e em PR.

| Check | O que verifica | Bloqueia o deploy? |
|---|---|---|
| Artigos | `check_site.py content`: front matter, traduções, `alt`, imagens pesadas | Sim |
| Build e links internos | `hugo --minify` e `check_site.py links` no site gerado | Sim |
| Ortografia (cspell) | Português e inglês nos artigos novos ou alterados (PR e push) e nos que entram no ar no dia (cron) | Sim |
| Navegador (Playwright) | Home, artigo, troca de idioma, séries, palestras, feedback, 404, RSS e sitemap em PT e EN, sem erro no console, com giscus e newsletter na página | Sim |
| Links externos (lychee) | Links para outros sites no HTML gerado | Não, só avisa |
| Lighthouse | Performance, acessibilidade, boas práticas e SEO da home PT, de um artigo PT e da home EN | Não, só avisa |

Os dois últimos ficam em `.github/workflows/quality.yml` e rodam em push na `main`, em PR, toda segunda às 08:23 e manualmente. O resultado aparece no **Summary** do run. Não bloqueiam porque dependem de sites de terceiros e da máquina do runner.

Detalhes:

- **Ortografia:** só artigos novos ou alterados bloqueiam, para erro antigo não travar deploy. Palavra certa que o corretor não conhece (nome, ferramenta, jargão) vai em `tests/cspell-words.txt`, uma por linha. Para ignorar uma palavra só num artigo, use `<!-- cspell:ignore palavra -->` no texto. Código, URLs, caminhos e chaves do front matter são ignorados.
- **Playwright:** roda só no Chromium, num build local do site (`tests/.site`). Pedidos para fora (giscus, Umami, Sessionize, Buttondown, fontes) são bloqueados de propósito, então o teste não depende de serviço externo. Erros no console vindos desses pedidos bloqueados são ignorados; qualquer outro erro do site falha o teste.
- **lychee:** aceita 403 e 429 (site que bloqueia robô ou limita acesso), tenta de novo 3 vezes e guarda cache por 1 dia. Os sites excluídos estão em `lychee.toml`.
- **Lighthouse:** os limites ficam em `tests/lighthouserc.cjs` (performance 80, acessibilidade 85, boas práticas 95, SEO 95), abaixo das notas medidas em 29/10/2026.

Para rodar localmente (precisa de Node 20 ou mais novo):

```bash
npm ci --prefix tests                                   # uma vez
npx --prefix tests playwright install chromium          # uma vez

python3 scripts/check_site.py content
hugo --minify && python3 scripts/check_site.py links

python3 scripts/check_spelling.py                       # todos os artigos
python3 scripts/check_spelling.py content/posts/meu-artigo.md

npm run build --prefix tests                            # gera tests/.site
(cd tests && npx playwright test)                       # Playwright
(cd tests && npx lhci autorun --config=lighthouserc.cjs)  # Lighthouse

lychee --config lychee.toml --root-dir "$PWD/public" public   # depois de rodar hugo
```

## Rodando localmente

```bash
git clone --recurse-submodules https://github.com/sschonss/meu-blog.git
cd meu-blog
python3 scripts/sync_sessionize.py           # opcional: dados atuais do Sessionize
hugo server                                  # http://localhost:1313
```

Para gerar os ícones a partir de uma imagem local, use `pip install pillow` e depois `python3 scripts/build_favicons.py --source foto.jpg`.

## Deploy e proteção da main

- Todo push na `main` publica o site, depois que os testes do pipeline passam. Também é possível rodar manualmente em **Actions → Deploy Hugo site to Pages → Run workflow**.
- A `main` é protegida por um ruleset: só o dono do repositório pode enviar commits, e não é permitido force push nem apagar o branch.
- O workflow não faz commits, só gera e publica o site.

## Prévia de PR na Vercel

A produção continua no GitHub Pages (`luizschons.com`, pelo `hugo.yml`). A Vercel serve só para prévias: todo PR (e cada commit novo nele) ganha uma URL de prévia, e o bot da Vercel comenta o link no PR.

- **Projeto:** `meu-blog` na conta pessoal da Vercel (plano Hobby), ligado a este repositório pelo app da Vercel no GitHub.
- **Sem produção na Vercel:** o `vercel.json` desliga deploys da `main` (`git.deploymentEnabled`), e o projeto também tem um "Ignored Build Step" que pula qualquer build de produção. Assim não existe uma segunda cópia pública do site competindo na busca.
- **Acesso:** as prévias ficam atrás do Vercel Authentication (Deployment Protection, padrão "Standard Protection"). Só quem está logado na minha conta da Vercel abre o link; os outros recebem 401 ou a tela de login.
- **Build:** `hugo --gc --minify -e preview`, saída em `public/`. A versão do Hugo (extended) vem da variável `HUGO_VERSION` nas configurações do projeto na Vercel. Para trocar de versão, mude essa variável. O tema vem do submódulo, que a Vercel baixa sozinha. Os dados do Sessionize são os de `data/sessionize.json` já commitados.
- **Ambiente `preview`:** `config/preview/hugo.toml` só vale nas prévias e sobrescreve o `hugo.toml`:
  - mostra artigos agendados (data futura) e rascunhos (`buildFuture` e `buildDrafts`), para revisar o artigo antes de ele entrar no ar;
  - `baseURL = '/'`, então a prévia funciona tanto na URL do deploy quanto na URL da branch;
  - desliga comentários (giscus), newsletter (Buttondown) e o formulário de feedback das palestras, para a prévia não gravar nada em dados de produção.
- **Sem indexação:** o `vercel.json` manda o cabeçalho `X-Robots-Tag: noindex, nofollow` em tudo, o `robots.txt` fora de produção bloqueia tudo (`Disallow: /`) e o tema já coloca `<meta name="robots" content="noindex, nofollow">` fora de produção.
- **Sem analytics:** o Umami só entra com `hugo.IsProduction`, então as visitas nas prévias não contam.

O build de produção (`hugo --minify`, sem `-e`) não usa nada disso e gera exatamente o mesmo site de antes.

Para ver a prévia de um PR localmente, sem a Vercel:

```bash
hugo server -e preview
```
