# Meu VTT 🎲

Mesa virtual (estilo Roll20) para jogar D&D 5e com os amigos, direto no navegador.

## O que já funciona (Etapa 1)

- **Mesas com convite**: o mestre cria a mesa e manda o link; os jogadores entram só com o nome (sem cadastro).
- **Mapa**: o mestre envia uma imagem, ajusta a grade (tamanho e deslocamento) e mostra/esconde as linhas.
- **Tokens em tempo real**: arrastar com encaixe na grade (segure **Alt** para soltar livre), régua de distância em pés durante o arraste (regra padrão do 5e: diagonal = 5 ft), zoom com a roda do mouse.
- **Permissões**: o jogador só move o próprio token e só edita os PV dele. O mestre controla tudo, inclusive **tokens escondidos**, que os jogadores não recebem (a regra fica no banco, não só na tela).
- **Dados**: botões d4–d100, modificador, vantagem/desvantagem, notação completa no chat (`/r 2d20kh1+5 Ataque`, `4d6dl1`, `1d8+1d6+3`, `d%`), críticos destacados e **rolagem secreta** (só o mestre vê).
- **Chat** da mesa.

### Próximas etapas
2. Fichas de personagem D&D 5e (rolar direto da ficha), névoa de guerra, iniciativa e cenas.
3. Criador de token 2D em camadas.
4. (Opcional) Criador de miniatura 3D com peças prontas.

## Rodando no seu computador

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
npm install
npm run dev
```

Abra http://localhost:5173.

- Com o arquivo `.env` preenchido, o app usa o **Supabase** (é assim que se joga com os amigos).
- Sem `.env`, ele roda no **modo local**: tudo fica no seu navegador e cada aba vira um usuário diferente. Serve para testar sozinho.

## Supabase (banco, login e tempo real)

O projeto `meu-vtt` já está criado e com o banco configurado. Se precisar recriar do zero:

1. Crie um projeto em https://supabase.com.
2. Abra o **SQL Editor**, cole o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique em **Run**.
3. Em **Authentication → Sign In / Providers**, ative **Allow anonymous sign-ins**.
4. Em **Project Settings → API Keys**, copie a URL e a *publishable key* para o `.env`:

```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

Essa chave é pública de propósito: quem protege os dados são as policies (RLS) do `schema.sql`.

## Publicando na internet (Vercel, grátis)

1. Entre em https://vercel.com com sua conta do GitHub.
2. **Add New → Project** e importe o repositório `meu-vtt`.
3. A Vercel detecta o Vite sozinha. Em **Environment Variables**, adicione `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com os mesmos valores do `.env`.
4. Clique em **Deploy**. Pronto: mande o link da mesa para os seus amigos.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | gera a versão de produção em `dist/` |
| `npm test` | testes (rolagem de dados) |
| `npm run lint` | verificação de código |

## Estrutura

```
src/
  lib/dice.ts            rolagem de dados (com testes)
  lib/supabaseBackend.ts conexão com o Supabase (banco + tempo real + imagens)
  lib/localBackend.ts    modo local (localStorage + abas)
  components/MapCanvas   mapa, grade, tokens, régua
  components/ChatPanel   chat e dados
  pages/                 tela inicial e mesa
supabase/schema.sql      tabelas, permissões e tempo real
```

## Limitações conhecidas

- As rolagens são feitas no navegador de quem rola. Entre amigos tudo bem, mas alguém com conhecimento técnico conseguiria forjar um resultado.
- Os jogadores entram como usuários anônimos. Se alguém limpar os dados do navegador ou trocar de aparelho, entra de novo pelo link como um jogador novo, e o mestre precisa passar o token para essa pessoa (campo "Controlado por").
