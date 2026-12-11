# 🍒 Cherry Trades — guia de instalação

O visual do site é **exatamente o mesmo** que você me mandou (cores, fotos, banner, fundo).
O que mudou foi o que tem **por trás**: agora tem servidor, banco de dados, login, pagamento e painéis de verdade.

## O que funciona agora

| Coisa | Como funciona |
|---|---|
| **Cadastro/login** | E-mail + senha (senha criptografada) **ou** "Continuar com Google" |
| **Anúncios** | Vendedor cria, pausa, muda estoque, exclui, com foto opcional. Aparecem no catálogo na hora |
| **Compra** | Pix (QR Code e "copia e cola" gerados na tela, confirma sozinho), cartão em até 3x e boleto (esses dois abrem a página segura do Mercado Pago) |
| **Pagamento protegido** | O dinheiro fica retido. Vendedor marca a entrega → comprador confirma → saldo liberado. Se o comprador não fizer nada, libera sozinho em 72h. Se abrir disputa, **você** decide |
| **Taxas** | Plano do vendedor (9,99 / 11,99 / 12,99%) **+** a taxa real que o Mercado Pago cobrou, descontadas automaticamente |
| **Chat** | Comprador ↔ vendedor por anúncio/pedido |
| **Avaliações, favoritos, carrinho, busca, filtros** | Tudo real |
| **Saque** | Vendedor pede saque via Pix (normal/turbo) → você vê no Admin, paga e clica "Já paguei" |
| **Seu painel (Admin)** | Resumo do dinheiro, pedidos, **disputas** (reembolsar ou liberar), **saques**, usuários (verificar/banir), anúncios (destacar/remover), registros de erro |

Tudo que era demonstração (números falsos, vendedores inventados, QR falso, login de mentira, botão do Discord que não fazia nada) foi removido.

---

## 1) Rodar no seu computador (teste)

1. Instale o **Node.js versão 22.5 ou mais nova** (nodejs.org → versão LTS/Current). Não precisa instalar mais nada.
2. Copie `.env.example` para `.env` e preencha pelo menos `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
3. Abra o terminal na pasta e rode: `node --disable-warning=ExperimentalWarning server.js`
   (ou `npm start`)
4. Abra http://localhost:3000 e entre com o e-mail/senha de admin. No seu painel aparece **🛡️ Admin do site**.

## 2) Mercado Pago (para as vendas funcionarem)

1. Em **mercadopago.com.br/developers** crie uma aplicação.
2. Copie o **Access Token** e cole em `MP_ACCESS_TOKEN` no `.env`.
   - Comece com o token de **teste** (não move dinheiro de verdade). Troque pelo de **produção** quando estiver tudo certo.
3. Para o site avisar o pagamento sozinho, cadastre o **webhook** nas configurações da aplicação:
   - URL: `https://SEUSITE.com.br/api/webhook/mercadopago`
   - Evento: **Pagamentos**
   - Copie a "chave secreta" gerada e cole em `MP_WEBHOOK_SECRET`.
   - (Rodando no seu PC não dá para receber webhook, mas **a tela do Pix confirma sozinha mesmo assim**, porque o site pergunta ao Mercado Pago a cada poucos segundos.)
4. Sua conta do Mercado Pago precisa ter **chave Pix** cadastrada para o Pix funcionar.
5. "Até 3x sem juros" é configuração da **sua conta** no Mercado Pago (parcelamento). O site só limita em 3 parcelas.

## 3) Login com Google

1. Entre em **console.cloud.google.com** → crie um projeto.
2. **APIs e serviços → Tela de permissão OAuth**: tipo *Externo*, coloque nome do app e seu e-mail.
3. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**.
4. Em **URIs de redirecionamento autorizados** coloque exatamente:
   - `http://localhost:3000/auth/google/callback` (teste)
   - `https://SEUSITE.com.br/auth/google/callback` (produção)
5. Cole o **ID do cliente** em `GOOGLE_CLIENT_ID` e a **chave secreta** em `GOOGLE_CLIENT_SECRET`.
6. Na tela de permissão, clique em **Publicar aplicativo** (senão só os e-mails de teste conseguem entrar).

## 4) Colocar no ar

Precisa de uma hospedagem que rode **Node 22+** e tenha **disco permanente** (o banco é o arquivo `data/cherry.db`; hospedagem gratuita que apaga o disco apaga seus pedidos e saldos!). Serve um VPS barato, Railway ou Render com disco persistente.

- Defina `BASE_URL=https://SEUSITE.com.br` (com https) e `TRUST_PROXY=1` se estiver atrás de proxy.
- Faça **backup da pasta `data/`** todo dia (ela tem banco e fotos).
- **Nunca** envie o arquivo `.env` para ninguém.

## 5) Dia a dia do admin

- **Saque:** Admin → Saques → faça o Pix na chave indicada (valor da coluna "Pagar") → "Já paguei".
- **Disputa:** Admin → Disputas → leia motivo, prova de entrega e a conversa → "Reembolsar comprador" (o estorno vai pelo Mercado Pago) ou "Liberar ao vendedor".
- **Vendedor verificado:** Admin → Usuários → "Verificar". Enquanto não for verificado, o vendedor **não consegue sacar** (para mudar, `REQUIRE_VERIFIED_TO_WITHDRAW=0`).

---

## ⚠️ Leia isto (o que eu NÃO consegui fazer/testar)

- **Eu não tenho suas credenciais, então testei o Mercado Pago e o Google com simulações** (65 testes automáticos + teste no navegador: cadastro, anúncio, compra com Pix, confirmação, disputa, reembolso, saque, ataques comuns). A **primeira compra de verdade com o token de teste do Mercado Pago é a prova final** — faça antes de abrir ao público.
- **Não tem e-mail automático** (recuperar senha, aviso de venda). Quem criou conta com senha e esqueceu precisa falar com o suporte; quem usa Google entra de novo pelo Google.
- **O saque é manual** (você paga o Pix). Automatizar exige a API de transferências do Mercado Pago.
- **Reter o dinheiro e repassar depois é uma operação financeira.** Confirme com o Mercado Pago se o seu modelo de marketplace é permitido na sua conta (existe o produto "Marketplace/Split" feito para isso). Isso e o **CNPJ/impostos/LGPD** valem uma conversa com contador e advogado.
- **Os Termos de Uso** do site são um texto-modelo. Peça a um advogado para revisar.
- **Promessas escritas no layout** que *você* precisa cumprir ou editar no `public/index.html`: "Suporte humano 24h", "Antifraude 24/7", "decide em até 24h", "Pix aprovado em segundos", "72h" (se mudar `RELEASE_HOURS`, edite os textos também).
- Vender contas de jogo pode violar as regras de algumas desenvolvedoras. Isso é risco do seu negócio, e a política de banimento de vendedores fica por sua conta.

## Para quem for mexer no código

`server.js` (API, banco, pagamentos) · `public/app.js` (telas) · `public/index.html` (layout, **não alterado** além dos textos/botões de demonstração) · `test/` (`npm test`).
