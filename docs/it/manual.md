# Manuale di Turnto

Questo manuale spiega come scrivere, controllare, giocare e pubblicare un librogame con Turnto 0.2. La [specifica](../spec.md) (in inglese) è il riferimento completo: questo manuale è il percorso per attraversarla.

Questo manuale è distribuito con licenza [CC BY-SA 4.0](../LICENSE.md). Gli esempi che contiene sono [CC0](../../examples/LICENSE.md): copiali liberamente nei tuoi libri. È la traduzione del [manuale inglese](../manual.md); se le due versioni non coincidono, vale quella inglese.

## Indice

1. [Installazione](#1-installazione)
2. [Il primo libro](#2-il-primo-libro)
3. [Sezioni e testo](#3-sezioni-e-testo)
4. [Scelte](#4-scelte)
5. [Stato del gioco](#5-stato-del-gioco)
6. [Effetti](#6-effetti)
7. [Dadi](#7-dadi)
8. [Combattimento](#8-combattimento)
9. [Sezioni speciali](#9-sezioni-speciali)
10. [Immagini](#10-immagini)
11. [Controllare un libro](#11-controllare-un-libro)
12. [Giocare e simulare](#12-giocare-e-simulare)
13. [La versione web](#13-la-versione-web)
14. [Il libro stampato](#14-il-libro-stampato)
15. [Numeri, edizioni e file di blocco](#15-numeri-edizioni-e-file-di-blocco)
16. [Demo e build parziali](#16-demo-e-build-parziali)
17. [Configurazione](#17-configurazione)
18. [Lingua](#18-lingua)
19. [Problemi comuni](#19-problemi-comuni)
20. [Versioni](#versioni)

## 1. Installazione

Ti serve [Node.js](https://nodejs.org) 20 o successivo. Per il libro stampato ti serve anche [Typst](https://typst.app) 0.13 o successivo.

```
npm install -g @zeruhur/turnto
turnto --version
```

Il pacchetto si chiama `@zeruhur/turnto` (npm non accetta il nome semplice `turnto`); il comando che installa è `turnto`.

Per aggiornare, esegui di nuovo lo stesso comando. Per provare le ultime modifiche prima di una release, installa da GitHub: `npm install -g github:zeruhur/turnto`.

Per lavorare su Turnto stesso, clona il repository ed esegui `npm install`, poi `npm run turnto -- <comando>`.

Se Typst non è nel percorso dei programmi, imposta la variabile d'ambiente `TURNTO_TYPST` con il percorso completo del programma `typst`.

I messaggi della riga di comando (errori, avvisi, rapporti) sono in inglese. Le frasi che Turnto scrive nei libri, invece, sono nella lingua del libro: vedi [Lingua](#18-lingua).

## 2. Il primo libro

Un libro è una cartella con un file `.turn` e, se vuoi, un file `turnto.toml` con le impostazioni. Crea `libro.turn`:

```
---
turnto: 0.1
title: Il vecchio mulino
author: Il tuo nome
lang: it
---

# inizio
@start
La ruota del mulino è ferma. La porta cigola nel vento.

-> dentro "Se vuoi entrare"
-> via "Se vuoi andartene"

# dentro
@end victory
Dentro, il fuoco è ancora caldo. Per stanotte sei al sicuro.

# via
@end death
La tempesta ti sorprende sulla strada aperta.
```

Poi, da quella cartella:

```
turnto check libro.turn       # cerca errori e problemi
turnto play libro.turn        # giocalo nel terminale
turnto build html libro.turn  # build/libro.html, da giocare nel browser
turnto build pdf libro.turn   # build/libro.pdf, pronto per la stampa
```

Non scrivi mai i numeri delle sezioni. Dai un nome alle sezioni (`inizio`, `dentro`) e Turnto le numera e le mescola. Nel libro stampato, "Se vuoi entrare" diventa "Se vuoi entrare, vai al **2**."

Un file ha tre parti, in quest'ordine: i metadati tra le righe `---`, un blocco di stato facoltativo e le sezioni. Un libro lungo può stare in più file: scrivi `@include capitolo2.turn` su una riga a sé, tra una sezione e l'altra. Un file incluso contiene solo sezioni.

## 3. Sezioni e testo

Una sezione comincia con `#`, uno spazio e un id, e finisce dove comincia la successiva:

```
# ponte_crollato | Il ponte crollato
Il ponte è crollato. Sotto di te il fiume ruggisce.

Sull'altra riva aspetta un traghettatore.
```

- L'**id** contiene lettere, cifre e trattini bassi, e comincia con una lettera. Per le sezioni usa le minuscole.
- Il **titolo** dopo `|` è facoltativo. Compare nella modalità debug del lettore web, non nel libro stampato.
- Il **testo** usa una piccola parte di Markdown: paragrafi separati da righe vuote, `*corsivo*`, `**grassetto**`, elenchi puntati con `*`. Scrivi le virgolette dritte: il libro stampato le trasforma in virgolette tipografiche.
- I **commenti** sono righe che cominciano con `%`. Non compaiono in nessun output.
- **Rimandi**: `[[ponte_crollato]]` nel testo stampa il numero di quella sezione ("le regole del combattimento sono al 12"). Nel lettore web è un link che mostra la sezione senza spostare il lettore. Usalo solo per informazioni; il lettore si sposta con le scelte.

Alcuni caratteri all'inizio di una riga hanno un significato: `#`, `@`, `->`, `?`, `+`, `-`, `!`, `else`, `:::` e `%`. Se una riga di testo deve cominciare con uno di questi, mettici davanti una barra rovesciata: `\- Aspetta!`. Un dialogo che comincia con un trattino di solito non ha bisogno di nulla, perché Turnto legge `- Chi va là?` come testo: vedi [Problemi comuni](#19-problemi-comuni).

Nel testo non esistono parti condizionate: "se hai la lanterna, vedi una porta" non può stare in un paragrafo, perché il libro stampato non può nascondere le parole. Scrivilo invece come una scelta.

## 4. Scelte

```
-> guado "Se vuoi attraversare il fiume a guado"
-> traghetto "Se vuoi chiamare il traghettatore"
-> accampamento
```

Una scelta è `->`, l'id di destinazione e un testo facoltativo. Il libro stampato aggiunge al testo ", vai al N." Una scelta senza testo è un passaggio obbligato: "Vai al N."

Una **condizione** con `?` rende una scelta disponibile solo ad alcuni lettori:

```
? corda -> discesa "Se hai una corda"
? oro >= 5 and not BAGNATO -> traghetto "Se paghi il traghettatore"
else -> guado "Altrimenti"
```

- Un oggetto o una parola chiave da soli sono veri se il lettore li ha.
- Punteggi e contatori si confrontano con `<`, `<=`, `=`, `>=`, `>`, con un numero o con un altro punteggio.
- Le condizioni si combinano con `not`, `and`, `or` e le parentesi.
- `else` è disponibile solo quando nessuna delle scelte condizionate che lo precedono lo è; deve essere l'ultima scelta. Usalo ogni volta che tutte le scelte hanno una condizione, altrimenti un lettore può restare bloccato.

Sulla carta, il lettore controlla la condizione da solo. Nel lettore web, una scelta non disponibile è nascosta (o mostrata disattivata, se preferisci: vedi [Configurazione](#17-configurazione)).

## 5. Stato del gioco

Tutto ciò che il lettore segna sulla scheda del personaggio si dichiara nel blocco di stato, dopo i metadati:

```
::: state
stat      ABILITA     "ABILITÀ"      1d6+6
stat      RESISTENZA  "RESISTENZA"   2d6+12
counter   oro         "moneta d'oro" "monete d'oro"  0..50  start 10
item      corda       "la corda"
item      lanterna    "la lanterna"
codeword  BAGNATO
inventory max 4
choose 2 of [corda, lanterna]
rule      RESISTENZA <= 0 -> morte
:::
```

| Riga | Significato |
| --- | --- |
| `stat ID "Nome" VALORE` | Un punteggio. Il valore è un numero, o dei dadi che il lettore tira all'inizio. Non può scendere sotto 0 né superare il valore iniziale, a meno che tu non aggiunga `min N`, `max N` o `max none`. |
| `counter ID "singolare" "plurale" MIN..MAX` | Un numero con un intervallo, come il denaro o i giorni. `start N` dà il primo valore (predefinito: il minimo). |
| `item ID "nome"` | Qualcosa che il lettore porta con sé. Il nome comprende l'articolo, come deve comparire in una frase: "la corda". |
| `codeword ID` | Una parola che il lettore spunta sulla scheda, per ricordare un evento. |
| `inventory max N` | Il numero massimo di oggetti che il lettore può portare. |
| `choose N of [...]` | All'inizio il lettore sceglie N oggetti. |
| `rule CONDIZIONE -> ID` | Una regola globale, controllata dopo ogni cambiamento: quando la condizione è vera, il lettore va subito alla destinazione. |

Tutti gli id dello stato condividono un unico spazio di nomi e distinguono maiuscole e minuscole. Per convenzione, scrivi punteggi e parole chiave in maiuscolo. Gli id usano solo lettere senza accenti: l'accento va nel nome tra virgolette (`ABILITA`, "ABILITÀ").

Il libro stampato deve esprimere ogni regola a parole. Una regola con un solo confronto ha la sua frase automatica ("Se RESISTENZA scende a 0 o meno, vai subito al 33."). Ogni altra regola ha bisogno di un testo:

```
rule BAGNATO and RESISTENZA <= 2 -> crollo "Se sei bagnato e debole"
```

Turnto scrive la pagina delle regole del libro stampato e la scheda del personaggio a partire da queste dichiarazioni.

## 6. Effetti

Gli effetti cambiano lo stato quando il lettore entra in una sezione:

```
# mercato
+ corda
- oro 3
+ BAGNATO
- RESISTENZA 2
- lanterna lost
Il venditore di lanterne prende le tue monete.
```

- `+` dà e `-` toglie. Punteggi e contatori vogliono un numero; oggetti e parole chiave no.
- `lost` segna un oggetto perso per sempre: il libro stampato aggiunge "Questa perdita è definitiva.", e il validatore avvisa se più avanti il libro lo restituisce.
- Gli effetti si applicano nell'ordine in cui li scrivi, e ognuno si stampa dove lo scrivi: prima del paragrafo, dopo, o tra due paragrafi.
- Gli effetti si applicano a ogni visita, come sulla carta. Per dare qualcosa una volta sola, proteggilo con una parola chiave.

Un effetto può avere una condizione. Poiché il libro stampato non sa esprimere una condizione da solo, dagli un testo:

```
? not CORDA_PRESA + corda "Se non l'hai ancora presa"
? not CORDA_PRESA + CORDA_PRESA "Se non l'hai ancora presa"
```

Questo stampa "Se non l'hai ancora presa, prendi la corda." Senza il testo, il validatore avvisa (W116).

I valori si fermano ai loro limiti: un contatore non scende mai sotto il minimo, un punteggio non supera mai il massimo. Un costo che il lettore potrebbe non poter pagare viene segnalato dalle simulazioni (W115); proteggilo con una condizione sulla scelta che porta lì.

## 7. Dadi

Un tiro di dadi è l'unica uscita della sua sezione:

```
! roll 2d6 <= ABILITA
  pass -> atterraggio
  fail -> caduta

! roll 1d6
  1-2 -> imboscata
  3-6 -> strada_tranquilla
```

- Con una prova (`<=` o `>=`, contro un punteggio o un numero) il tiro ha un ramo `pass` (riuscito) e un ramo `fail` (fallito).
- Senza prova è una tabella: gli intervalli devono coprire ogni totale possibile, senza vuoti e senza sovrapposizioni.
- I dadi si scrivono `NdM`, con un modificatore facoltativo: `2d6`, `1d6+2`.

I rami vanno rientrati sotto il tiro. Il libro stampato scrive la frase ("Tira due dadi. Se il risultato è minore o uguale al tuo punteggio di ABILITÀ, vai al 45. Altrimenti vai all'8.") oppure la tabella. Se la frase non ti piace, puoi cambiarla: vedi [Lingua](#18-lingua).

## 8. Combattimento

Turnto 0.1 ha un solo sistema di combattimento, un duello con due punteggi. Indica i punteggi nei metadati:

```
---
turnto: 0.1
title: La strada del sale
lang: it
duel: { attack: ABILITA, health: RESISTENZA, damage: 2, flee_cost: 2 }
---
```

Un duello è un blocco, ed è l'unica uscita della sua sezione:

```
# lupi
I lupi ti girano intorno.

::: duel
enemy  "Primo lupo"    ABILITA 7  RESISTENZA 6
enemy  "Secondo lupo"  ABILITA 6  RESISTENZA 5
win    -> dopo_lo_scontro
flee   2 -> fuga
:::
```

A ogni round il lettore tira due dadi e aggiunge il suo punteggio di attacco, poi tira per l'avversario. Il totale più alto vince il round, e chi perde perde `damage` punti di salute. Gli avversari combattono uno alla volta. Con `flee N`, il lettore può fuggire dopo N round, pagando `flee_cost` punti di salute. Un libro con duelli ha bisogno di una regola globale sul punteggio di salute, come `rule RESISTENZA <= 0 -> morte`.

Il libro stampato spiega le regole del combattimento una volta sola, nella pagina delle regole, e mostra ogni duello come una tabella con le caselle per spuntare la salute degli avversari. `turnto sim` dà le probabilità esatte di vincere ogni duello, per il lettore iniziale più debole, medio e più forte: usale per bilanciare gli scontri.

### Altre meccaniche: i plugin

Un **plugin a blocchi** aggiunge un altro tipo di blocco, per un inseguimento, una pesca di carte o un sistema di combattimento tuo. Un plugin è un modulo JavaScript; la [specifica](../spec.md#9-combat-and-plugins) descrive cosa deve contenere. In `examples/plugins/chase/` ce n'è uno completo.

Indica nei metadati i plugin che il libro usa, con le loro impostazioni sotto il nome del plugin:

```
---
turnto: 0.1
title: I segugi di Varrow
lang: it
plugins: [chase]
chase: { speed: AGILITA, stamina: RESISTENZA }
---
```

Poi scrivi il suo blocco alla fine di una sezione, come un duello:

```
::: chase
pursuer "I segugi" 8
lead    1
escape  3 -> fiume
caught  -> preso
:::
```

Il libro non dice dove si trova il codice. Il modulo lo indichi a Turnto quando compili, dalla riga di comando oppure una volta sola in `turnto.toml`:

```
turnto check segugi.turn --plugin ./chase.mjs
```

```toml
[plugins]
chase = "./chase.mjs"
```

Da quel momento ogni comando usa il plugin: `turnto check` controlla i suoi blocchi e ne riporta le probabilità, `turnto play` e la versione web li giocano, `turnto build pdf` li stampa e aggiunge le loro regole alla pagina delle regole, e `turnto map` disegna le loro uscite. Un plugin gira con tutti i permessi del tuo computer, e la versione web mette il suo codice nella pagina: usa solo plugin di cui ti fidi.

## 9. Sezioni speciali

Le direttive vanno nelle righe subito dopo l'intestazione della sezione.

| Direttiva | Uso |
| --- | --- |
| `@start` | La prima sezione. Una sola per libro. Prende il numero 1. |
| `@end victory`, `@end death`, `@end other` | Un finale: vittoria, morte o altro. Nessuna uscita. Se il libro ha una sola vittoria, prende l'ultimo numero, come nei librogame classici. |
| `@fixed N` | Dà alla sezione un numero fisso. |
| `@front` | Una sezione senza numero prima della sezione 1, per l'introduzione o le regole del tuo mondo. |
| `@generic` | Una sezione raggiungibile da più punti, che riporta indietro con `-> return`. Vedi sotto. |
| `@decoy` | Una sezione a cui non porta nessuna scelta, per i lettori che barano sfogliando. Il validatore non la segnala. |
| `@only pdf`, `@only html` | La sezione esiste in un solo output. Le scelte che portano lì spariscono dall'altro. |
| `@tag NOME` | Un'etichetta, per le demo e le build parziali. |
| `@keep-together` | Chiede al libro stampato di non dividere la sezione su due pagine. |
| `@plate PERCORSO "Didascalia" [bleed]` | Un'illustrazione a piena pagina per la sezione. Vedi [Immagini](#10-immagini). |

**Sezioni generiche.** Sulla carta non esiste "torna dove eri". Una sezione generica risolve il problema: il libro stampato ne stampa una copia per ogni sezione che porta lì, e in ogni copia `return` diventa il numero giusto.

```
# tempietto | Il tempietto sulla strada
@generic
+ RESISTENZA 2
Ti riposi un poco.

-> return "Quando sei pronto a ripartire"
```

Ogni copia costa un numero e spazio sulla pagina, quindi il validatore avvisa quando una sezione generica si raggiunge da troppi punti (W110).

## 10. Immagini

Le **illustrazioni nel testo** (spot art) vanno dentro il testo, come un'immagine Markdown con attributi:

```
![Un orco con una clava](art/orco.png){spot center width=40%}
```

`center`, `left` o `right`, e una larghezza in percentuale della colonna di testo o come lunghezza (`40mm`). In Turnto 0.1, `left` e `right` si stampano come immagini su una riga a sé. Il testo tra parentesi quadre è il testo alternativo per chi non vede l'immagine: scrivilo, tranne che per gli ornamenti puramente decorativi.

Le **tavole** occupano una pagina intera:

```
# drago | Il drago
@plate art/drago.png "Il drago emerge dall'acqua" bleed
```

La didascalia riceve il numero della sezione ("vedi 147"), perché in un libro mescolato la tavola cade tra sezioni che non c'entrano. Una tavola va nella prima pagina successiva che ha spazio. Con `bleed` copre la pagina fino oltre il bordo di rifilo, cioè nell'abbondanza.

Il validatore controlla ogni immagine: file mancanti (E008), risoluzione sotto i 300 dpi alla dimensione di stampa (W111), tavole che verranno tagliate perché hanno una forma diversa dalla pagina (W112), testo alternativo mancante (W113). Usa file PNG o JPEG, dentro la cartella del libro.

## 11. Controllare un libro

```
turnto check libro.turn
```

Il rapporto elenca errori (E), avvisi (W) e statistiche. Gli errori bloccano le build; gli avvisi sono problemi da guardare. Ogni riga dà il codice, il file, la riga, la sezione e una spiegazione. La [specifica](../spec.md#10-validation) elenca tutti i codici.

Gli avvisi più utili:

| Codice | Cosa significa | Cosa fare |
| --- | --- | --- |
| W101 | Nessun percorso porta a questa sezione | Aggiungi una scelta che porti lì, segnala con `@decoy`, oppure eliminala |
| W102 | Una sezione senza uscite e senza `@end` | Aggiungi uscite, oppure falla diventare un finale |
| W103 | Una scelta la cui condizione non è mai vera (probabile) | Controlla che il libro dia ciò che la condizione chiede, su un percorso che arriva lì |
| W104 | I lettori restano chiusi in un ciclo senza uscita (probabile) | Aggiungi un'uscita che ogni lettore può prendere |
| W105 | Qualcosa che il lettore ottiene, ma che nulla controlla mai | Usalo, oppure toglilo |
| W106 | Qualcosa che viene controllato, ma che nessuna parte del libro dà | Dallo da qualche parte |
| W109 | Solo scelte condizionate e nessun `else` | Aggiungi `else`, oppure assicurati che le condizioni coprano ogni lettore |
| W114 | Il lettore può accumulare un contatore all'infinito | Aggiungi un costo, oppure proteggi il guadagno con una parola chiave |
| W116 | Una condizione che il libro stampato non sa esprimere | Aggiungi un testo all'effetto condizionato o alla regola |

Gli avvisi segnati **(probable)** vengono dalle partite simulate, non da una dimostrazione: Turnto gioca il libro molte volte e segnala ciò che non è mai successo, o ciò che è andato storto. Quasi sempre hanno ragione, ma controllali. Gli altri sono certi.

`turnto check` gioca 1.500 partite. Le statistiche alla fine mostrano quanto spesso ogni tipo di giocatore vince, muore o resta bloccato, quanto dura una partita, quali finali sono più frequenti, quali sezioni sono più e meno visitate, e le probabilità di ogni duello.

### La mappa del libro

```
turnto map libro.turn
```

scrive `build/libro.map.html`, una mappa di tutto il libro. Aprila nel browser. Ogni riquadro è una sezione, con il numero, l'id e il titolo; ogni freccia è un'uscita. Le frecce tratteggiate hanno una condizione, quelle spesse sono dadi e combattimenti, quelle punteggiate sono i ritorni dalle sezioni generiche e i `[[rimandi]]` nel testo. La partenza ha il bordo verde, i finali sono pieni, le sezioni irraggiungibili hanno il bordo ocra, e un piccolo contrassegno conta gli avvisi di una sezione.

Trascina per spostarti, usa la rotella o due dita per ingrandire, scrivi un numero o un id nella casella di ricerca per andare a una sezione. Fai clic su una sezione per vederne il testo, dove porta, cosa porta lì, i problemi e la riga nel sorgente. Il pulsante **Visits** colora ogni sezione in base a quanto spesso le partite simulate ci sono entrate: una sezione pallida che dovrebbe contare è una sezione che i lettori vedono di rado.

Per mettere il grafo in un documento, scrivilo come testo:

```
turnto map libro.turn --format mermaid > mappa.mmd
turnto map libro.turn --format dot | dot -Tsvg > mappa.svg
```

Mermaid si visualizza su GitHub e in molti editor; DOT ha bisogno di [Graphviz](https://graphviz.org).

## 12. Giocare e simulare

```
turnto play libro.turn --seed 5
```

gioca il libro nel terminale: il testo, gli effetti, i tiri e i duelli round per round. Scrivi `s` per vedere la scheda e `q` per uscire. Con lo stesso `--seed` i dadi si ripetono, così puoi rigiocare una partita.

```
turnto sim libro.turn --runs 20000
```

gioca più partite di `turnto check` (10.000 se non indichi altro) e stampa lo stesso rapporto, con statistiche e avvisi probabili più affidabili. Turnto gioca un terzo delle partite con ognuna di tre strategie: a caso, prudente (evita le perdite, fugge quando è ferito) e avida (cerca i guadagni). Un libro che il giocatore a caso vince molto più spesso di quello prudente forse premia l'avventatezza; un libro in cui la maggior parte delle partite resta bloccata ha una trappola.

Il file o la cartella sono facoltativi: in una cartella con un `turnto.toml`, `turnto check` usa il suo `book.entry`.

## 13. La versione web

```
turnto build html libro.turn
```

scrive `build/libro.html`: un solo file, con le immagini dentro, che funziona offline su qualsiasi dispositivo. Mandalo, mettilo su un sito, o aprilo da un telefono.

Il lettore mostra l'introduzione e la scelta iniziale degli oggetti, poi le sezioni numerate con le stesse frasi del libro stampato. Gioca i tiri e i duelli, chiede cosa lasciare quando l'inventario è pieno, salva la partita nel browser, e può salvarla su file e ricaricarla. In modalità debug (il pulsante Debug, o `#debug` alla fine dell'indirizzo) mostra gli id delle sezioni e lo stato, permette di saltare a qualsiasi sezione, modificare lo stato e annullare.

In `turnto.toml` puoi scegliere se le scelte non disponibili sono nascoste o disattivate, se i dadi si tirano da soli o se il lettore scrive i risultati dei suoi dadi veri, e se l'annullamento è sempre disponibile o solo in debug.

## 14. Il libro stampato

```
turnto build pdf libro.turn
```

scrive `build/libro.typ` (il sorgente Typst) e `build/libro.pdf`. Il libro ha un frontespizio, le sezioni `@front`, una pagina di regole scritta a partire dalle tue dichiarazioni, la scheda del personaggio con la griglia delle parole chiave, e le sezioni numerate in ordine.

Imposta la pagina nei metadati:

```
page: { size: a5, bleed: 3mm }
```

Formati conosciuti: `a4`, `a5`, `a6`, `b5`, `letter`, `digest` (5,5 x 8,5 pollici), `6x9in`, `5x8in` e `pocket` (4,25 x 6,87 pollici, il tascabile da edicola). Senza `page`, il libro prende il formato del suo template, con 3 mm di abbondanza, come chiedono i servizi di stampa su richiesta come Lulu e Amazon KDP.

### Template

Il template decide l'aspetto del libro. Turnto ne ha due:

| Template | Pagina | Aspetto |
| --- | --- | --- |
| `classic` | A5 | Corpo 10, numeri delle sezioni centrati, numeri di pagina in basso. È il predefinito. |
| `pocket` | 4,25 x 6,87 pollici | Corpo 9, e nell'angolo esterno in alto di ogni pagina l'intervallo delle sezioni che contiene, per esempio **12–15**, così il lettore trova un numero sfogliando, come nei librogame tascabili degli anni Ottanta. |

Sceglilo in `turnto.toml`:

```toml
[build]
template = "pocket"
```

oppure per una sola build: `turnto build pdf libro.turn --template pocket`.

Per cambiare caratteri, dimensioni o decorazioni, copia la cartella di un template (`templates/classic` nel pacchetto di Turnto) accanto al tuo libro, modifica `lib.typ` e indica il percorso: `template = "./il-mio-template"`. Il file `template.json` nella cartella stabilisce il formato di pagina predefinito, il margine e quanto può essere lunga una sezione prima di potersi dividere tra due pagine. La [specifica](../spec.md#typst-template-interface) elenca le funzioni che un template deve avere.

### Sezioni divise tra due pagine

Il numero di una sezione non resta mai da solo in fondo a una pagina: passa alla pagina successiva insieme al suo testo. Le sezioni brevi e quelle segnate `@keep-together` non si dividono mai su due pagine. Quelle più lunghe sì, e un lettore che va a una sezione e scopre che continua sul retro perde il filo.

Per questo `turnto build pdf` esegue un **ciclo di impaginazione**. Compila il libro, misura dove cade ogni sezione e rinumera le sezioni libere, in modo che meno sezioni si dividano su due pagine e meno scelte mostrino la loro destinazione sulla stessa doppia pagina, dove il lettore potrebbe leggere in anticipo. Non sposta mai la partenza, la vittoria, i numeri `@fixed` o bloccati, e non mette mai una scelta e la sua destinazione a numeri vicini. Poi compila di nuovo e tiene i nuovi numeri solo se il libro è davvero migliorato. Un rapporto tipico:

```
Layout: split sections 23 -> 0, targets visible on the same spread 7 -> 0 (4 compilations)
```

Le sezioni più lunghe di una pagina si dividono sempre; il rapporto dice quante sono (`I202  7 sections are split across two pages ... (7 of them longer than a page)`). Accorciale, oppure accettalo.

Il ciclo scrive i suoi numeri in `build/libro.layout.json`. La versione web, le demo e `turnto lock` li usano, così ogni output ha gli stessi numeri: **costruisci prima il PDF**, poi il resto. Se il libro è cambiato dall'ultimo PDF, le altre build lo segnalano. Per tenere i numeri mescolati senza ciclo, usa `--no-layout` oppure imposta `layout = false` in `[build]`. Con `shuffle: none` il ciclo non parte: l'ordine lo decidi tu.

## 15. Numeri, edizioni e file di blocco

Turnto numera le sezioni a ogni build: la partenza è 1, l'unica vittoria è l'ultima, le sezioni `@fixed` tengono il loro numero e le altre vengono mescolate, in modo che nessuna scelta porti al numero successivo o precedente. Lo stesso libro con lo stesso `build.seed` riceve sempre gli stessi numeri, e il PDF e la versione web li condividono sempre.

Mentre scrivi, lascia che Turnto rinumeri liberamente. Quando il libro è pronto per la stampa, costruisci il PDF un'ultima volta, così il ciclo di impaginazione dice la sua, poi blocca i numeri:

```
turnto build pdf libro.turn
turnto lock libro.turn
```

Questo scrive `libro.numbers.lock` accanto al libro. Da quel momento le sezioni tengono i loro numeri, e le sezioni nuove ne ricevono di nuovi. Una seconda edizione corretta tiene i numeri della prima, così errata, recensioni e soluzioni restano valide. Conserva il file di blocco insieme al libro, nel controllo di versione.

Se rinomini una sezione dopo il blocco, dillo al file di blocco:

```
turnto lock rename vecchio_id nuovo_id
```

Altrimenti il validatore segnala la voce del file di blocco come superata (E007).

## 16. Demo e build parziali

Segna le sezioni di un'anteprima gratuita con `@tag demo`, poi:

```
turnto build pdf libro.turn --demo
turnto build html libro.turn --demo
```

La demo contiene solo le sezioni segnate (e quelle `@front`). Ogni scelta che esce dalla demo porta a una sezione finale con il testo che indichi nei metadati:

```
demo: { ending: "La storia continua nel libro completo." }
```

La demo tiene i numeri del libro completo, così chi poi lo compra trova gli stessi numeri. `--only ETICHETTA` e `--exclude ETICHETTA` fanno altre build parziali. Prima di costruirlo, Turnto controlla il libro filtrato come un libro a sé.

## 17. Configurazione

`turnto.toml`, accanto al libro, contiene le impostazioni della build. Ogni chiave è facoltativa.

```toml
[book]
entry = "libro.turn"       # il file da usare quando non ne indichi uno

[build]
out = "build/"             # dove vanno gli output
seed = 42                  # il seme del mescolamento e delle simulazioni
template = "classic"       # oppure "pocket", o il percorso di una cartella
layout = true              # il ciclo di impaginazione di turnto build pdf
layout_iterations = 4      # le compilazioni che il ciclo può provare

[validate]
check_runs = 1500          # partite giocate da turnto check
sim_runs = 10000           # partite giocate da turnto sim
generic_copies = 5         # W110 oltre questo numero di copie di una sezione generica
min_dpi = 300              # W111 sotto questa risoluzione

[player]
unavailable_choices = "hidden"   # oppure "disabled"
dice = "auto"                    # oppure "manual"
undo = "debug"                   # oppure "always"

[plugins]
chase = "./plugins/chase.mjs"    # il modulo di ogni plugin a blocchi, relativo al libro
```

`--plugin MODULO` sulla riga di comando aggiunge un modulo, oppure sostituisce quello che `turnto.toml` indica per lo stesso plugin.

## 18. Lingua

Imposta `lang: it` o `lang: en` nei metadati. Ogni frase che Turnto scrive (scelte, effetti, tiri, regole, la scheda, i pulsanti del lettore) viene da un catalogo in quella lingua. Il tuo testo resta come l'hai scritto.

In italiano Turnto elide la preposizione davanti ai numeri che si leggono con una vocale ("vai al 12" ma "vai all'8", "vai all'11", "vai all'80") e unisce preposizione e articolo ("a il" diventa "al"). Vale per ogni frase del catalogo, anche per quelle che cambi tu.

Per cambiare una frase, sostituisci la sua chiave nei metadati:

```
messages:
  goto: "Vai al paragrafo {n}."
  item.gain: "Raccogli {item}."
```

Le chiavi e i loro segnaposto sono nella [specifica](../spec.md#7-printed-text-and-language) e in `src/messages.ts`.

## 19. Problemi comuni

**Una riga di dialogo è diventata un effetto, oppure E003 dice che un id non è dichiarato.** Una riga che comincia con `+` o `-` è un effetto solo se contiene esattamente un id, con un numero facoltativo. `- Chi va là?` è testo, ma `- Aspetta` sembra un effetto. Scrivi `\- Aspetta`.

**W109 su una sezione dove ogni lettore soddisfa una delle condizioni.** Il validatore non sempre vede che le tue condizioni coprono ogni caso. Aggiungi `else` all'ultima, oppure riscrivile come una condizione e un `else`.

**W103 su una scelta che sai essere possibile.** Gli avvisi probabili vengono dalle simulazioni: un percorso molto raro può non essere mai giocato. Aumenta `check_runs`, oppure controlla che il percorso non sia bloccato da una condizione precedente.

**Il libro stampato mostra un numero senza sezione (W117).** Un `[[rimando]]` punta a una sezione che esiste solo nell'altro output. Sposta il rimando in una sezione con lo stesso `@only`.

**E018 dice che un plugin non ha un modulo.** Il libro dichiara un plugin in `plugins:`, ma non hai indicato il suo modulo. Aggiungi `--plugin ./modulo.mjs`, oppure aggiungi il plugin a `[plugins]` in `turnto.toml`.

**Typst non viene trovato.** Installa Typst, oppure imposta `TURNTO_TYPST` con il suo percorso.

## Versioni

Turnto ha due numeri di versione.

- **Lo strumento** (`turnto --version`, `package.json`) segue il [Versionamento Semantico](https://semver.org/lang/it/). Prima della 1.0, una versione minore (0.2.0) può cambiare il comportamento; una versione patch (0.1.1) corregge solo errori.
- **Il formato** (`turnto: 0.1` in ogni libro, e la versione dello schema dell'IR) ha un numero maggiore e uno minore. Un compilatore accetta i libri della sua versione di formato e di quelle precedenti, e rifiuta quelli più recenti (E012). Una nuova versione minore del formato aggiunge soltanto; una nuova versione maggiore può cambiare il significato dei libri esistenti.

Turnto 0.2 implementa il formato 0.1. Ogni release è elencata nel [CHANGELOG](../../CHANGELOG.md) (in inglese). Per fare una release, aumenta la versione in `package.json`, aggiungi la sua sezione al CHANGELOG e unisci la modifica in `main`: il workflow di release vede una versione senza tag, prova il codice, crea il tag `vX.Y.Z`, pubblica una release su GitHub con il pacchetto e pubblica lo stesso pacchetto [su npm](https://www.npmjs.com/package/@zeruhur/turnto), con la provenienza. Anche un tag `vX.Y.Z` inviato a mano avvia una release, se corrisponde a `package.json`.
