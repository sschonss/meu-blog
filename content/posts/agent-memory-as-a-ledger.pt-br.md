---
title: 'Memória curada ou log imutável? O que a memória de agentes aprende com um ledger'
date: 2026-12-08
description: 'Um estudo novo diz que agentes que buscam no próprio log de eventos empatam ou superam sistemas de memória especializados. Por que isso soa familiar para quem trabalha com pagamentos, e onde a memória curada ainda ganha.'
translationKey: agent-memory-as-a-ledger
tags: ['IA', 'Arquitetura']
---

Seu agente de IA diz que o time "combinou" usar uma certa biblioteca. Você não lembra de ter combinado nada. Pergunta de onde veio aquilo, e o agente só consegue apontar uma anotação na memória dele: uma linha, escrita semanas atrás, resumindo uma conversa que não existe mais. Foi uma decisão ou só uma ideia solta num brainstorm? Ninguém consegue conferir, porque o original foi jogado fora quando o resumo foi escrito.

Esse é o problema da memória que só guarda resumos. Um resumo é um palpite sobre o que vai importar depois. Quando o palpite erra, a informação some.

Este artigo olha para um estudo recente que testou outro caminho: guardar todos os eventos que o agente viu, nunca editar nenhum, e deixar o agente buscar neles quando a pergunta chega. O resultado é uma boa notícia para quem já trabalha com pagamentos, porque é a mesma ideia que a gente usa todo dia: **o ledger é a verdade, e o saldo é só uma visão dele.**

Ele continua o artigo [Ensinar uma vez só: uma memória compartilhada para os agentes de código do time](/pt-br/posts/loom-shared-memory-coding-agents/). Aquele era sobre *onde* o conhecimento do time mora. Este é sobre *qual formato* a memória deve ter: um log de eventos ou um conjunto de resumos.

## Antes de começar: quatro palavras

- **Ledger (livro-razão):** a lista de todas as movimentações de uma conta, como um extrato bancário. Linhas só são adicionadas. Ninguém apaga uma linha.
- **Projeção (ou visão):** algo calculado a partir do ledger. O saldo é uma projeção: você soma as linhas e chega num número. Se o número se perder, é só calcular de novo.
- **Event sourcing:** um jeito de construir software em que o que você guarda é a lista de eventos, e todo o resto (saldos, relatórios, telas) é uma projeção dessa lista.
- **Log imutável:** uma lista que só cresce. Depois que um evento é gravado, ele nunca é alterado nem apagado.

## Como pagamentos resolveram isso há muito tempo

Pense numa conta bancária. O banco não guarda "o saldo é 80" e sobrescreve esse número a cada compra. Ele guarda as movimentações: um depósito de 100, uma compra de 30, o estorno dessa compra, uma compra de 20. O saldo é a soma.

Isso tem algumas consequências que todo mundo que trabalha com pagamentos aprende cedo:

- **Erro se corrige com linha nova.** Se uma compra foi cobrada por engano, ninguém edita a compra. Entra um estorno. O histórico mostra as duas coisas.
- **O saldo sempre pode ser refeito.** Se a tabela de saldos corromper, você reprocessa o ledger e calcula de novo.
- **Todo número tem origem.** Quando a cliente pergunta "por que meu saldo é 80?", dá para mostrar as linhas que chegam nesse valor.
- **O mesmo evento nunca conta duas vezes.** Cada movimentação tem um id. Se a mesma mensagem chega duas vezes, a segunda é ignorada. Isso se chama idempotência.

Agora olhe como muitos sistemas de memória de agentes funcionam. O agente conversa com o usuário, e alguma coisa extrai "fatos" da conversa e salva. Depois, um fato novo pode sobrescrever o antigo. A conversa em si muitas vezes é descartada. É o equivalente a um banco que guarda só o saldo e joga o extrato fora.

![Diagrama: à esquerda, um extrato de pagamentos com quatro lançamentos (depósito de 100, compra de 30, estorno dessa compra, compra de 20) e o saldo de 80 calculado a partir deles. À direita, um log de eventos de um agente com quatro eventos (o usuário diz que a janela de deploy é das 8h às 14h, o resultado de uma ferramenta, o usuário muda a janela para 9h às 15h, uma anotação) e o resumo da memória calculado a partir deles. Nos dois casos as linhas nunca são editadas, e o saldo ou o resumo podem ser jogados fora e refeitos a partir das linhas.](/images/posts/agent-memory-as-a-ledger/ledger-pt.svg)

## O que o estudo encontrou

Em 2 de dezembro de 2026, o Arjun Kumar publicou [The bitter lesson for agent memory](https://hatchery.build/blog/the-bitter-lesson-for-agent-memory) no blog da [Hatchery](https://hatchery.build/), uma empresa que faz ferramentas para construir e testar sistemas de memória de agentes. O post gerou uma discussão grande no [Hacker News](https://news.ycombinator.com/item?id=50779419), com mais de 600 pontos.

O título faz referência a um ensaio famoso, [The Bitter Lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html) ("a lição amarga"), que defende que métodos gerais, como busca e aprendizado, acabam vencendo sistemas construídos com muito conhecimento humano feito à mão. A pergunta do estudo foi: isso vale também para memória de agentes?

O experimento foi simples de propósito. Nenhuma etapa para extrair fatos, nenhuma etapa para consolidar depois. O histórico do agente ficou num log de eventos em [SQLite](https://www.sqlite.org/), e o agente ganhou ferramentas para buscar nele com busca de texto completo ([FTS5](https://www.sqlite.org/fts5.html)) e para rodar consultas SQL só de leitura. Esse era o sistema de memória inteiro.

Eles compararam isso com sistemas de memória especializados em cinco benchmarks públicos de memória. Alguns resultados relatados no artigo:

- No DolphinBench (600 tarefas), o log bruto fez **85,7% com custo de US$ 4,73**. Um sistema de memória especializado fez 84,0% com US$ 11,84, e o [Mem0](https://mem0.ai/), uma camada de memória para agentes bem conhecida, fez 70,7% com US$ 96,21.
- No LongMemEval V1 ficou na frente, com 94,6% e 92,2% nos dois tamanhos testados. No LongMemEval V2 não venceu: 79,8%, logo atrás de outro sistema com 81,2% que também busca nas transcrições brutas.
- Os resultados melhoraram com modelos mais fortes. Quanto maior o histórico, maior o ganho: no maior teste (10 milhões de tokens de conversa), trocar para um modelo mais forte levou de 53,2% para 67,0%. O artigo explica que modelos mais fortes escrevem consultas SQL melhores.
- Num benchmark sobre aprender de uma sessão para outra, o log bruto praticamente dobrou a nota de um agente sem memória. Adicionar uma "wiki" que o agente reescreve entre as tarefas ajudou os modelos menores, mas o ganho sumiu nos modelos mais fortes.

O resumo do autor é que buscar no log bruto "supera ou empata" com sistemas especializados em todos os principais benchmarks de memória e melhora junto com a inteligência do modelo.

Dois cuidados, por honestidade. Alguns números dos concorrentes nos gráficos foram informados pelos próprios fornecedores, e o estudo foi publicado por uma empresa que vende benchmark para sistemas de memória. Além disso, o desenho proposto no fim do artigo não foi implementado nem medido ali; o autor diz que isso fica para um próximo texto. Vale ler o original antes de citar os números.

## Por que resumos perdem informação

O argumento central do artigo é sobre *quando* você comprime a informação.

Uma memória que extrai fatos na hora da conversa precisa adivinhar quais perguntas vão vir depois. Ela grava "o usuário prefere respostas curtas" e descarta o resto. Se, meses depois, a pergunta for sobre algo que ela descartou, não tem o que buscar.

Buscar no log funciona ao contrário. Nada é comprimido antes. Quando a pergunta chega, o agente procura exatamente o que aquela pergunta precisa. O artigo chama isso de adiar a compressão até a hora da pergunta.

O artigo traz um bom exemplo concreto. Numa tarefa, o agente precisa calcular uma estatística sobre preços de produtos num banco de dados. A pegadinha: depois de uma migração, a tabela tem três colunas de preço, e só uma está certa. Um modelo intermediário, com as anotações de uma wiki, usou quatro consultas e mesmo assim errou, porque as anotações não tinham guardado qual coluna usar depois da migração. Um modelo mais forte buscou "electronics price" no log bruto, achou os eventos em volta da migração, leu, e respondeu com uma única consulta correta.

É o mesmo motivo pelo qual um time de pagamentos guarda o extrato. O saldo diz "80". Só o extrato diz que uma compra foi estornada, quando e por quê.

## O desenho: um log, várias visões

O artigo propõe uma memória feita de camadas de visões sobre um único log de eventos imutável. Ele compara isso com a memória de um computador: um cache pequeno e rápido em cima, um disco grande e mais lento embaixo.

- **L0, cache quente:** fatos pequenos que já estão dentro do contexto. Zero saltos. Exemplo: o fuso horário do usuário, que o agente precisa toda vez que marca uma reunião. Cada fato guarda uma referência para o evento de onde veio.
- **L1, índice:** resumos de episódios e ponteiros para o log. Um salto. Como o índice de um livro: ele não tem o conteúdo, ele diz qual página abrir.
- **L2, log de eventos:** todos os eventos, só cresce. A fonte da verdade. Sem limite, e o mais lento para buscar.

![Diagrama: três camadas de memória do agente, de cima para baixo. L0, o cache quente, guarda fatos pequenos que já estão no contexto, zero saltos, cada um apontando para o evento de onde veio. L1, o índice, guarda resumos e ponteiros para o log, um salto. L2, o log de eventos, guarda todos os eventos, só cresce, é a fonte da verdade. O agente olha o L0 primeiro, depois o L1, e busca no L2 se precisar. Setas à direita mostram que L1 e L0 são refeitos a partir do L2. Uma nota ao lado diz que entradas curadas e revisadas por pessoas, como uma memória compartilhada do time, também ficam nas camadas de cima, como visões.](/images/posts/agent-memory-as-a-ledger/layers-pt.svg)

O que mais importa é o que acontece quando algo muda. No exemplo do artigo, se o usuário se muda de cidade, a localização no cache é invalidada e ligada ao evento novo. Nada é sobrescrito no log. Em termos de pagamentos: o saldo muda porque chegou uma linha nova, não porque alguém editou o número.

Se você for construir algo assim, a disciplina de pagamentos vale quase palavra por palavra:

1. **Nunca edite um evento.** Uma correção é um evento novo ("agora a janela de deploy é das 9h às 15h"), e as visões acompanham.
2. **Dê a cada evento um id e uma ordem.** Se o mesmo evento for gravado duas vezes (um retry, uma queda no meio), ele precisa contar uma vez só. E "qual veio por último" precisa ter uma resposta clara.
3. **Toda visão aponta para a origem.** Um fato no cache diz qual evento o gerou. Quando o agente disser "a gente combinou", ele consegue mostrar a linha.
4. **Visões podem ser jogadas fora.** Se um resumo está errado ou a lógica de resumir melhorou, apague e refaça a partir do log. Essa é a grande vantagem: você pode mudar de ideia sobre como resumir, porque o original continua lá.

## Onde a memória curada ainda ganha

Nada disso quer dizer que memória curada é um erro. O próprio artigo diz que buscar no log a cada pergunta pode não ser prático, principalmente quando a latência importa. E no HN o autor acrescentou que até o desenho em camadas ainda tem "engenharia demais" para o gosto dele. A memória curada ainda ganha em vários pontos:

- **Orçamento de contexto.** A janela de contexto é pequena e cara. Um fato curto e revisado custa poucas palavras. Buscar num log grande custa tempo e tokens a cada pergunta.
- **Latência.** Num chat com uma pessoa esperando, zero saltos ganha de uma busca. É exatamente por isso que o artigo mantém uma camada L0.
- **Fatos pequenos e estáveis.** "A janela de deploy é de segunda a sexta" não precisa ser redescoberta no histórico toda vez.
- **Conhecimento revisado por pessoas.** Um log bruto registra tudo, inclusive as ideias que foram descartadas. Comentários no HN descreveram exatamente isso: um brainstorm de janeiro tratado como decisão em maio. Uma entrada curada é diferente: alguém decidiu que aquilo é verdade. Isso tem um valor que o log sozinho não tem.
- **Modelos menores.** No estudo, a wiki entre tarefas ajudou os modelos menores e intermediários. Se o agente roda num modelo pequeno, a camada curada é um apoio de que ele ainda precisa.
- **O que você não guarda não vaza.** Mais sobre isso na próxima seção.

Isso também explica como as duas ideias se encaixam. A memória compartilhada do [artigo anterior](/pt-br/posts/loom-shared-memory-coding-agents/) guarda respostas curtas e operacionais, e caminhos para ferramentas e documentação. No modelo do ledger, ela é uma visão: a camada de cima, revisada por pessoas, rápida de ler. O que muda é a postura. A memória curada não é a fonte da verdade. É uma visão que deveria conseguir dizer de onde veio, e que pode ser refeita quando ficar desatualizada.

## Os riscos: um log que nunca esquece

Um log que guarda tudo também guarda o que não devia.

**Segredos.** Agentes rodam comandos e leem arquivos. Um token impresso no terminal, uma senha num arquivo de configuração, uma string de conexão numa mensagem de erro: tudo isso cai no log. Num resumo, provavelmente seria descartado. Num log imutável, fica para sempre, disponível para quem puder buscar. A solução é limpar antes de gravar: detectar e mascarar segredos *antes* de o evento entrar no log, não depois.

**Dados pessoais.** O nome de uma cliente, um número de documento, um endereço citado numa conversa. A LGPD dá às pessoas o direito de pedir que os dados delas sejam apagados. Mas o log é, por definição, algo que você não apaga. Como conciliar as duas coisas? Algumas técnicas comuns, em linguagem simples:

- **Mascarar antes de gravar.** Troque os valores sensíveis por um marcador (`[número do cartão]`) antes de salvar. O evento continua dizendo "o usuário mandou um número de cartão", mas não qual.
- **Crypto-shredding.** Criptografe os dados de cada pessoa com uma chave só dela, e guarde as chaves separadas. Quando essa pessoa pedir para ser esquecida, você apaga a chave. As linhas continuam no log, mas ninguém consegue mais ler. É como um cofre em que você destrói a única chave: o cofre está lá, o conteúdo ficou inacessível.
- **Retenção.** Decida quanto tempo cada tipo de evento vive. "Conversas brutas por 90 dias, depois fica só o resumo revisado" é uma política válida. Log imutável não precisa ser log eterno.
- **TTL nas visões.** TTL (time to live, tempo de vida) é uma data de validade. Um fato no cache pode expirar sozinho e ser refeito a partir do log, se o log ainda permitir. Isso evita que fatos velhos vivam para sempre na camada rápida.

**Acesso.** Se o log tem tudo, a pergunta "quem pode buscar nele?" vira uma decisão de arquitetura, não um detalhe. Em pagamentos, ninguém dá a todo sistema acesso de leitura ao ledger inteiro. O mesmo cuidado vale aqui: logs separados por usuário ou por time, e limite de qual agente pode consultar qual log.

Repare que esses são os casos em que a memória curada leva vantagem: o que nunca entrou não precisa ser apagado.

## Como começar

Se você está desenhando uma memória para agentes, algumas perguntas para fazer antes de escolher uma ferramenta:

- O evento original fica guardado, ou só o que foi extraído dele?
- Quando a memória afirma algo, ela consegue mostrar de onde veio?
- Se a lógica de resumir mudar, dá para refazer os resumos?
- Os segredos são mascarados antes de gravar?
- Existe uma política de retenção, e um jeito de esquecer uma pessoa?
- Quais fatos foram revisados por pessoas, e quais foram só deduzidos pelo agente?

Um primeiro passo simples: ao lado da memória curada que você já tem, guarde o histórico bruto das sessões, com segredos mascarados e data de validade. Depois, faça cada entrada curada apontar para o evento que deu origem a ela.

## Conclusão

O estudo sugere algo que times de pagamentos sabem há muito tempo: resumos são úteis, mas não são a verdade. A verdade é a lista de eventos, e todo o resto é uma visão dela. Guarde o log, construa resumos em cima dele e trate cada resumo como algo que pode ser jogado fora e refeito.

A memória curada não vai embora. Ela vira a camada rápida e revisada lá em cima, que é exatamente o papel que ela faz melhor. E o log precisa do mesmo cuidado que um ledger precisa: segredos mascarados, retenção, um jeito de esquecer e acesso controlado.

## Glossário

- **Ledger:** a lista de todas as movimentações de uma conta. Só cresce.
- **Projeção / visão:** algo calculado a partir dos eventos, como um saldo ou um resumo. Pode ser refeito.
- **Event sourcing:** guardar os eventos como fonte da verdade e derivar todo o resto deles.
- **Log imutável:** uma lista de eventos que nunca é editada.
- **Idempotência:** processar o mesmo evento duas vezes dá o mesmo resultado que processar uma vez.
- **Busca de texto completo:** procurar palavras dentro de muito texto, como um buscador faz.
- **Janela de contexto:** quanto texto o modelo consegue ler de uma vez numa conversa.
- **Mascarar (redaction):** trocar um valor sensível por um marcador antes de salvar.
- **Crypto-shredding:** tornar dados ilegíveis apagando a chave que os criptografa.
- **TTL (time to live):** uma data de validade para um dado.

## Fontes

- [The bitter lesson for agent memory](https://hatchery.build/blog/the-bitter-lesson-for-agent-memory), Arjun Kumar, Hatchery, 2 de dezembro de 2026
- [Discussão no Hacker News](https://news.ycombinator.com/item?id=50779419)
- [The Bitter Lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html)
- [SQLite FTS5](https://www.sqlite.org/fts5.html)
- [Mem0](https://mem0.ai/)
- [Ensinar uma vez só: uma memória compartilhada para os agentes de código do time](/pt-br/posts/loom-shared-memory-coding-agents/)
