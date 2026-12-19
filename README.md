# Henrique Finanças — Android v1.2 + versão web online (PWA)

Finanças pessoais **online e sincronizadas em tempo real**, com login
por e-mail e senha, recuperação de senha pelo e-mail, entrada por
digital no Android e a mesma conta/dados no app e na versão web.
Usa o projeto Supabase que José já tem (o mesmo do site de loterias —
o login por e-mail é compartilhado entre os dois).

- **Versão web (PWA):** https://jhenriqueit.github.io/henrique-financas/
- **Android:** v1.2 (versionCode 3), instala **por cima** das versões
  anteriores sem perder dados nem login (mesma assinatura).

## Versão web no Chrome (totalmente online)

1. Abra **https://jhenriqueit.github.io/henrique-financas/** no Chrome.
2. Entre com o **mesmo e-mail e senha** do app. Suas contas, cartões,
   lançamentos, orçamento e metas aparecem sincronizados; o que mudar
   aqui aparece no app na hora, e vice-versa.
3. Para virar ícone na tela inicial: menu **⋮** do Chrome →
   **Instalar app** (ou **Adicionar à tela inicial**).
4. **Atualiza sozinha**: quando houver versão nova, ela entra ao
   reabrir/recarregar a página. Não precisa excluir nem baixar nada.

Sem internet, a página abre com a última cópia guardada e as
alterações sincronizam quando a conexão voltar — mas os dados vivem
na sua conta online, não presos a um aparelho.

## E-mail de confirmação e recuperação de senha

- Cadastro novo: chega um e-mail de confirmação. Toque no link: ele
  abre a **página online** já confirmando e entrando.
- "Esqueci minha senha" (no app ou na web): chega um e-mail com link.
  Toque nele: a **página online abre na tela de nova senha**; salve e
  faça login com a nova senha no app e na web.
- Os e-mails são o modelo padrão do Supabase (em inglês, só com link).
  Textos em português e código digitável no corpo do e-mail exigem
  SMTP próprio no Supabase — fica como melhoria futura. Por isso o
  caminho principal é o link; se algum e-mail trouxer código, há a
  opção discreta **"Tenho um código"** nas telas de recuperação.
- No Android, o código de recuperação guardado no cadastro continua
  valendo como alternativa sem internet.

## Atualização do app Android (sem excluir e baixar de novo)

- Ao abrir, o app confere se há versão nova. Se houver, mostra o
  aviso **"Atualização disponível"** → **Baixar e atualizar**.
- Também dá para conferir manualmente em
  **Ajustes → Verificar atualização**.
- A nova versão **instala por cima**: dados, login e digital ficam.
  O Android só pede para confirmar a instalação (e, na primeira vez,
  pode pedir autorização para instalar pelo navegador — autorize só
  para o Chrome/navegador que você usa).
- A conferência lê `version.json` na página online e baixa
  `Henrique-Financas.apk` do mesmo endereço.

## O que mudou na v1.2

- **Rolagem corrigida de verdade**: a causa era a combinação de
  `overflow-x:hidden` em html+body, `overscroll-behavior:none` e
  `touch-action` em todos os elementos, somada ao modo "overview" do
  WebView — isso travava o rolar para cima/baixo no POCO. Agora a
  página rola naturalmente em todas as abas, com barra de rolagem
  visível e navegação inferior sem cobrir o conteúdo.
- **Sem modal/texto de "offline"**: os textos dizem a verdade — dados
  online sincronizados, cache só quando sem internet. Se faltar
  entrar na nuvem, a barra superior mostra o botão claro
  **"Entrar para sincronizar"**.
- **Link do e-mail abre na página online** (confirmação e nova
  senha), com o deep link do app mantido como alternativa.
- **Atualização por dentro** (acima) e **versão web PWA** completa:
  login/cadastro/recuperação, sincronização em tempo real com a
  mesma tabela do Android, apagar/editar/adicionar contas e cartões,
  começar do zero, orçamento, metas, moedas e ocultar saldo.
- Mantidos: digital, código de recuperação local, apagar cartões e
  exemplos, sem nome do Instagram.

## Digital e código de recuperação (Android)

- Depois do primeiro login, o app oferece ativar a **digital**. Com
  ela ligada, ao reabrir ele pede o dedo antes de mostrar as
  finanças (botão **Digital** na barra superior liga/desliga).
- No cadastro aparece um **código de recuperação** (mostrado uma
  vez). Guarde: ele troca a senha mesmo sem internet.

## Painel do Supabase (já configurado)

Já feito no projeto existente, sem alterar o site de loterias:
tabela `henrique_financas_estado` com RLS por usuário e tempo real
(arquivo `supabase-schema.sql`, pode rodar de novo sem problema) e
Redirect URLs `https://jhenriqueit.github.io/henrique-financas/`,
`https://jhenriqueit.github.io/henrique-financas/**` e
`henriquefinancas://reset-password`.

> O projeto gratuito pausa se ficar muito tempo sem uso; se pausar,
> e-mail e sincronização param até retomar no painel.

Nunca compartilhe a chave `service_role` nem a senha da conta
Supabase. A chave que vai no app/web é a pública ("anon"), protegida
pelas regras RLS: cada usuário só enxerga a própria linha.

## Instalação

- O APK é assinado com chave de teste. Se o Android bloquear como
  "não seguro", **não desative proteções** do aparelho — o caminho
  seguro é publicar em teste interno na Play Store (conta de
  desenvolvedor + pacote assinado com chave de upload própria).

## Para desenvolver

- Android: Java nativo (sem AndroidX) em
  `android/app/src/main/java/com/henrique/financas/` (`MainActivity`,
  `Store`, `Crypto`, `SupabaseAuth`, `SupabaseConfig`, `SyncManager`,
  `SyncLogic`, `UpdateChecker`) e a interface financeira em
  `android/app/src/main/assets/www/`.
- PWA: pasta `henrique-financas-pwa/` (raiz publicável no GitHub
  Pages), com `index.html`, `auth.js` (login/sync/realtime/links de
  e-mail), `manifest.webmanifest`, `service-worker.js`
  (network-first), `banner.jpg`, `version.json` e
  `Henrique-Financas.apk` (colocado na publicação).
- Compilar Android:
  `JAVA_HOME=<jdk17> ANDROID_SDK_ROOT=<sdk> ./scripts/build-apk-manual.sh`
- Testes (JVM, sem rede): `CryptoTest`, `SyncLogicTest` e
  `UpdateLogicTest` em `tests/`.
