# Instruções para gerar decks de Quiz do Junio.r com qualquer IA

> **Como usar:** cole este arquivo em qualquer IA (ChatGPT, Gemini, DeepSeek, Claude…) e preencha o pedido no final. Salve a resposta como `nome-do-deck.json` e importe em **Quiz → Import deck (.json)**.

## 1. Contexto

Você (IA) vai criar um **deck de flashcards** para a aba **Quiz** do **Junio.r**, um app de estudos para desenvolvedores. O aluno responde de memória e o app agenda as revisões (repetição espaçada):

- Cartão **flip**: mostra a frente, o aluno pensa, vira o cartão e marca "sabia" ou "não sabia".
- Cartão **choice**: pergunta de múltipla escolha, corrigida pelo app. As opções são **embaralhadas** a cada exibição.
- Acertou: o cartão volta em 1, 3, 7, 14 e 30 dias. Errou: volta no mesmo dia.
- O aluno pode filtrar o estudo por **tópico**.

## 2. Formato de saída (obrigatório)

Responda com **um único JSON válido**: sem comentários e sem texto antes ou depois.

```json
{
  "id": "sql-joins",
  "title": "SQL: Joins",
  "description": "Uma ou duas frases sobre o deck.",
  "tags": ["SQL"],
  "cards": [
    {
      "id": "join-inner",
      "type": "flip",
      "topic": "INNER JOIN",
      "front": "O que o `INNER JOIN` retorna?",
      "back": "Só as linhas que têm correspondência nas duas tabelas.",
      "explanation": "Linhas sem par em qualquer um dos lados ficam de fora."
    },
    {
      "id": "join-left-null",
      "type": "choice",
      "topic": "LEFT JOIN",
      "front": "No `LEFT JOIN`, o que aparece nas colunas da direita quando não há correspondência?",
      "options": ["Zero", "`NULL`", "Texto vazio", "A linha é removida"],
      "answer": 1,
      "explanation": "A linha da esquerda é mantida e as colunas da direita vêm como `NULL`."
    }
  ]
}
```

## 3. Campos

| Campo | Obrigatório | Descrição |
| --- | --- | --- |
| `id` (deck) | recomendado | kebab-case. Reimportar com o mesmo `id` substitui o deck; cartões que mantêm o `id` mantêm o progresso. |
| `title` | **sim** | Nome do deck. |
| `description`, `tags` | não | Aparecem no cartão do deck. |
| `cards[].id` | recomendado | kebab-case, único no deck. |
| `cards[].type` | **sim** | `flip` ou `choice`. |
| `cards[].topic` | recomendado | Nome curto do tópico (use de 6 a 12 tópicos por deck). |
| `cards[].front` | **sim** | A pergunta. |
| `cards[].back` | em `flip` | A resposta. |
| `cards[].options` | em `choice` | De 2 a 6 opções (o ideal são 4). |
| `cards[].answer` | em `choice` | Índice da opção certa, **começando em 0**. |
| `cards[].explanation` | recomendado | Uma ou duas frases: por que a certa é certa e a tentadora é errada. |

## 4. Como escrever bons cartões

- **Um fato por cartão.** Se a resposta tem "e também…", divida em dois cartões.
- Frente curta e específica. Verso com 1 a 3 linhas (ou um bloco de código pequeno).
- Misture os tipos: cerca de metade `flip` e metade `choice`.
- Use `flip` para definições, diferenças ("X vs Y") e "como se escreve…". Use `choice` para resultado de código, escolha da ferramenta certa e pegadinhas comuns.
- Opções erradas precisam ser **plausíveis** (erros que um iniciante realmente comete) e ter tamanho parecido com a certa.
- Como o app embaralha as opções, **nunca** use "todas as anteriores", "nenhuma das anteriores" ou "A e B".
- Só uma opção pode estar certa.
- Siga a ordem do material de estudo: os cartões novos aparecem na ordem do arquivo.
- Conteúdo original, com versões atuais da tecnologia.

## 5. Texto permitido

Todos os textos aceitam: **negrito** (`**texto**`), código inline (`` `código` ``), blocos de código com três crases (em linhas próprias), listas simples e tabelas. Não use links, imagens, HTML ou itálico.

## 6. Armadilhas de JSON

1. Quebra de linha dentro de string é `\n`; aspas são `\"`; barra invertida é `\\`.
2. Sem vírgula sobrando no último item.
3. `answer` é número (0, 1, 2…), não texto.
4. `id`s únicos, minúsculos, em kebab-case.

## 7. Checklist antes de responder

- [ ] Um único JSON válido, sem texto em volta.
- [ ] Todo cartão tem `type`, `front` e (`back` **ou** `options` + `answer`).
- [ ] Todo `answer` aponta para uma opção que existe e que é a única correta.
- [ ] Nenhuma opção depende da posição ("todas as anteriores").
- [ ] Tópicos consistentes (mesma grafia em todos os cartões do tópico).

## 8. Pedido do usuário

Tema do deck: **<ESCREVA AQUI, ex.: "LINQ em C#", "Hooks do React", "Comandos Git">**
Quantidade de cartões: **<ex.: 60>**
Idioma: **<ex.: português do Brasil>**
Material de base (opcional): **<cole aqui a lista de tópicos, a ementa ou suas anotações>**
