---
title: 'Rastreando exceções de produção no Laravel sem instalar um SDK'
date: 2026-12-10
description: 'O que o Laravel Cloud já entrega para exceções sem nenhum pacote para instalar, o que um laboratório mostrou e quando o Nightwatch ou um SDK como o Sentry ainda vale a pena.'
translationKey: laravel-exceptions-without-an-sdk
tags: ['PHP', 'Observabilidade']
---

É sexta-feira, quase seis da tarde, e alguém avisa que o checkout está retornando erro. Você abre os logs e encontra uma linha: "Payment gateway did not answer in time". Aí começam as perguntas. Foi uma requisição ou quatrocentas? De qual usuário? Começou com o último deploy? Foi uma requisição web ou um job na fila? Uma linha de log é um bom começo, mas não é uma resposta.

A solução de sempre é instalar um **SDK**, um kit de código de um fornecedor que você adiciona ao app e que envia cada erro para os servidores dele. Funciona, mas é mais uma coisa para instalar, configurar, atualizar e confiar com os seus dados. Este artigo faz uma pergunta menor: **até onde dá para chegar sem ele?** Um laboratório pequeno responde com saída real, e o resto do artigo compara as opções.

## Antes de começar: três palavras

- **SDK:** um kit de código de um fornecedor que você instala no app. Pense numa campainha com câmera: você instala na porta, e ela reporta para o aplicativo do fabricante.
- **Stack trace:** a lista de chamadas que levou ao erro, da linha que falhou até o ponto de entrada. Funciona como um rastro de recibos: você segue para trás para ver quem chamou quem.
- **Sampling (amostragem):** guardar só uma fração dos eventos. Em vez de registrar toda requisição, você registra uma em dez, como uma pesquisa que pergunta para um visitante em cada dez.

## O laboratório

O laboratório é um app Laravel 13.46.0 pequeno com quatro rotas, tudo rodando localmente, sem serviço pago e sem nada publicado em nuvem alguma. Cada rota falha de um jeito:

- **unhandled:** o código lança uma exceção e ninguém captura.
- **handled:** o código captura a exceção, chama `report()` e responde ao usuário com uma mensagem amigável.
- **job:** um job na fila falha dentro de um worker, depois.
- **leaky:** uma exceção cuja mensagem contém uma chave.

Toda requisição também leva dados do [Context](https://laravel.com/docs/context) do Laravel, um lugar para anexar valores, como o id do usuário, que acompanham a requisição, inclusive até os jobs na fila. O usuário logado nos exemplos tem o id 42.

## Nível 1: só os logs

O Laravel escreve os erros com o [Monolog](https://github.com/Seldaek/monolog), e o canal `stderr` envia tudo para a saída de erro padrão, um objeto JSON por linha. Esse é o formato que a [página de logs do Laravel Cloud](https://cloud.laravel.com/docs/logs) diz ler da saída padrão ou da saída de erro. É também o que qualquer plataforma consegue coletar do seu app sem código extra. Esta é a linha da rota unhandled:

```json
{"message":"Payment gateway did not answer in time",
 "context":{"order_id":"ord_1001","waited_ms":8000,"userId":42,
   "exception":{"class":"App\\Exceptions\\PaymentGatewayTimeout","code":0,
                "file":"routes/web.php:9"}},
 "level_name":"ERROR","extra":{"user_id":42,"plan":"pro"}}
```

O Laravel já fez bastante de graça. O id do usuário apareceu sozinho como `userId`, os dados do `Context` apareceram em `extra`, e o método `context()` da própria exceção acrescentou o id do pedido. Mas o laboratório também mostrou os limites:

- **Sem stack trace por padrão.** A linha tinha 447 bytes e nenhum trace. Com `includeStacktraces` ligado, ela foi para 6.531 bytes.
- **Tratada e não tratada parecem iguais.** A rota com `report()` e a rota sem tratamento geraram linhas quase idênticas.
- **A falha de um job não traz o nome do job.** A linha do job que falhou tinha a mensagem e os dados do `Context`, mas o nome do job, a fila e a tentativa não eram campos próprios.
- **Segredos viajam na mensagem.** A rota "leaky" escreveu a chave no log do jeito que ela era.

## Nível 2: a plataforma lê por você

O [Laravel Cloud tem um recurso chamado Issues](https://cloud.laravel.com/docs/issues) que transforma exceções em itens rastreáveis, e ele não pede nenhum pacote. Segundo a documentação, ele captura toda exceção que o Laravel reporta em requisições HTTP, jobs na fila, comandos Artisan e tarefas agendadas, ignorando erros de validação e respostas `404`. Cada ocorrência traz a classe, a mensagem, o stack trace, o deploy que estava no ar, o id do usuário, detalhes da requisição ou do job, o contexto da exceção e o Context do Laravel. O recurso é gratuito durante o beta e só funciona para apps Laravel PHP. Ele vem ligado em apps novos, mas **desligado em apps criados antes dele existir**, então um app mais antigo precisa que alguém ligue na aba Issues do ambiente.

Como isso funciona sem pacote? O laboratório olhou o próprio framework. No `laravel/framework` 13.46.0 existe uma classe chamada `Illuminate\Foundation\Cloud\ExceptionReporter`. Ela não faz nada a não ser que a plataforma defina variáveis de ambiente (`LARAVEL_CLOUD` e `LARAVEL_CLOUD_EXCEPTIONS`), e aí ela envia cada exceção para um socket Unix local. Esses nomes vêm da leitura do código-fonte, não da documentação, então trate como um detalhe de implementação que pode mudar.

Eu não toquei no Laravel Cloud para escrever este artigo. Em vez disso, o laboratório definiu essas variáveis na mão e colocou um listener pequeno no socket, fazendo o papel da plataforma. As mesmas quatro requisições geraram quatro eventos. Este é o primeiro, encurtado:

```json
{"_cloud_event":"exception","handled":false,"user_id":"42",
 "exception_context":{"order_id":"ord_1001","waited_ms":8000},
 "laravel_context":{"user_id":42,"plan":"pro"},
 "execution_type":"request",
 "execution_context":{"method":"GET","url":".../checkout/unhandled",
   "route":{"path":"/checkout/unhandled","action":"Closure"},
   "headers":{"authorization":["Bearer [13 bytes redacted]"]}},
 "class":"App\\Exceptions\\PaymentGatewayTimeout",
 "trace":[{"file":"routes/web.php","line":9}, "..."]}
```

Comparado com a linha de log, três lacunas fecharam:

- **`handled` é explícito.** A rota com `report()` saiu como `true` e a sem tratamento como `false`.
- **O job sabe o que é.** O evento dele trouxe a classe `App\Jobs\SendInvoice`, a conexão, a fila e o número da tentativa.
- **Segredos em headers são ocultados** dentro do app, antes de qualquer coisa sair. O header `Authorization` saiu como `Bearer [13 bytes redacted]` e o valor do cookie como `[3 bytes redacted]`.

Duas coisas não fecharam. A chave na mensagem da rota "leaky" continuou lá, porque a redação descrita na documentação cobre campos do payload da requisição, headers e entradas de comandos, não a mensagem da exceção. E o laboratório viu mais um detalhe: com esse setup padrão, as quatro exceções **deixaram de aparecer no stderr**. O reporter tem uma opção `stop` que vem `true` por padrão e diz ao Laravel para pular os outros callbacks de report. Não sei o que um ambiente real define, então, se você depende dos logs, confira se as exceções continuam aparecendo neles.

## Nível 3: um pacote, do Laravel ou não

O próximo passo é um pacote. O [Laravel Nightwatch](https://nightwatch.laravel.com/docs/start-guide) é o produto de monitoramento do próprio Laravel. Ele pede `composer require laravel/nightwatch`, um token e um processo agente que fique rodando. No Laravel Cloud, a [integração](https://cloud.laravel.com/docs/environments#nightwatch-integration) roda o agente para você e injeta as configurações, incluindo `NIGHTWATCH_REQUEST_SAMPLE_RATE=0.1`. Ou seja, ele amostra uma requisição em dez, mas a [documentação diz](https://nightwatch.laravel.com/docs/exceptions) que, por padrão, ele ainda captura qualquer requisição que lance exceção, porque a taxa de amostragem de exceções é 100%. O Nightwatch conta duas exceções como o mesmo problema quando classe, código, arquivo e linha coincidem, e oferece um [callback `redactExceptions`](https://nightwatch.laravel.com/docs/exceptions) para limpar segredos das mensagens de exceção.

O [Sentry](https://docs.sentry.io/platforms/php/guides/laravel/) é o SDK de terceiros mais conhecido. Ele pede `composer require sentry/sentry-laravel` e um DSN, o endereço que diz ao SDK para onde enviar os eventos. Um `composer require --dry-run` no app do laboratório mostrou o tamanho de cada escolha: o Nightwatch adicionou 1 pacote (v1.30.7), o Sentry adicionou 6 (`sentry-laravel` 4.31.0 e cinco dependências).

A documentação do Cloud diz que o Issues [funciona junto com o Nightwatch e outras ferramentas](https://cloud.laravel.com/docs/issues), então não é uma escolha de um ou de outro.

![Diagrama: uma exceção em um app Laravel segue três caminhos. Caminho 1, o log: o app escreve uma linha JSON no stderr e a plataforma lê. Caminho 2, o monitoramento de erros embutido: um código que já está dentro do laravel/framework envia um evento para um socket local e o Laravel Cloud mostra como um issue, sem pacote para instalar. Caminho 3, um pacote: o Nightwatch ou o Sentry é instalado com o Composer, envia eventos para o serviço próprio e precisa de um token ou DSN.](/images/posts/laravel-exceptions-without-an-sdk/paths-pt.svg)

## Qual escolher

| | Só logs | Cloud Issues | Nightwatch | Sentry SDK |
| --- | --- | --- | --- | --- |
| Pacotes para instalar | nenhum | nenhum | 1 | 6 |
| Configuração extra | nenhuma | ligar o recurso (apps antigos) | token e agente, automático no Cloud | um DSN |
| Onde funciona | qualquer plataforma | Laravel Cloud, Laravel PHP | Laravel, com guias para vários hosts | várias linguagens |
| Além das exceções | não | logs e requisições ficam em outras páginas do Cloud | requisições, jobs, queries, logs | traces, profiling, logs |

Minha leitura é simples. Se você só precisa saber o que quebrou e quem foi atingido, os dois primeiros níveis já fazem muito, e o Cloud Issues não custa nada para instalar. Se você também quer ver o quanto as coisas estão lentas, ou roda fora do Laravel Cloud, um pacote se paga. No meu setup eu deixo o Nightwatch ligado e o monitoramento de erros do Cloud desligado, e este laboratório foi o meu jeito de entender o que o monitoramento de erros do Cloud acrescentaria por cima.

## O que eu não consegui provar

O laboratório nunca foi publicado no Laravel Cloud, então tudo sobre o Issues na interface vem da documentação, e os eventos do socket vêm do código do framework e do meu substituto local. Também não rodei o Nightwatch nem o Sentry, porque os dois enviam dados para serviços externos. Os números deles aqui são apenas as contagens de pacotes.

## Para fechar

Um SDK é uma ferramenta, não uma obrigação. Antes de adicionar um, leia o que a sua plataforma e o seu framework já fazem com uma exceção. Neste laboratório, só o framework transformou uma linha de log simples em um evento com uma flag, o nome do job, um usuário e headers ocultados. Qualquer que seja a sua escolha, lembre da última lição do laboratório: a redação no Cloud cobre payloads, headers e entrada de comandos, então mantenha segredos fora das mensagens de exceção por conta própria.
