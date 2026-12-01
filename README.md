# Aniimo Egg Heist Map

Projeto **open source** e **próprio** de overlay de mapa para a **Operação: Roubo dos Ovos** do
jogo **Aniimo**. Aproveita os mapas dos Santuários Aleatórios e monta um overlay **quase
transparente** que fica sobre o jogo, mostrando **baús, ovos, chaves, portas, salas de desafio
e bosses** — com leitura da sua localização, igual ao site
[aniimo.kr/pt-br/palace-finder](https://aniimo.kr/pt-br/palace-finder).

> **Sobre o site aniimo.kr (MOANIIMO):** o site **não tem código aberto no Git** — não existe
> repositório público do MOANIIMO. O app aqui foi feito do zero, usando as **imagens públicas
> de mapa e de ícones** que o próprio site serve.

## Recursos

- **32 Santuários Aleatórios** (23 em uso + 9 não usados), com filtro por **camada/dificuldade**
  (**Dourado** = Caos, **Roxo** = Difícil, **Azul** = Iniciante) e busca.
- **Overlay sobreposto e quase transparente**: opacidade, zoom, rotação, arrasto e redimensionamento.
- **Ícones selecionáveis** (toggle): **baús, ovos, chaves, porta principal, porta secundária,
  salas de desafio e bosses** — você escolhe o que aparece.
- **Tela grande** (sobre o jogo) **ou pequeno no canto**.
- **Leitura de localização**: captura o **minimapa** da tela do jogo (compartilhamento de tela),
  você confirma qual Santuário corresponde e o overlay abre aquele mapa. Ajusta a sua posição
  clicando com **Alt** no mapa.
- **Calibração de ícones**: toque no mapa para posicionar cada ícone onde ele fica. Os marcadores
  ficam salvos **por Santuário** (localStorage) — cada jogador ajusta o seu.
- **Flutuar sobre o jogo** (Document Picture-in-Picture, Chrome/Edge PC) e **Janela grande** para
  segundo monitor.

O app **não lê nem modifica arquivos ou a memória do jogo** — é só uma página web que exibe as
imagens de mapa/ícones servidas publicamente pelo aniimo.kr.

## Como usar

1. Servir o diretório com qualquer servidor HTTP simples:

   ```bash
   python3 -m http.server 8000
   ```

2. Abrir `http://localhost:8000/` no navegador.
3. Escolher um Santuário (filtro por cor/dificuldade) → **Abrir overlay**.
4. Ajustar **opacidade** (deixe transparente para ver o jogo), **zoom**, **rotação**.
5. Escolher a **camada de ícones** que quer ver (baús, ovos, chaves…).
6. **Localização**: clicar **Capturar minimapa**, compartilhar a tela do jogo, arrastrar uma
   caixa sobre o minimapa, confirmar e escolher o Santuário correspondente. Depois clicar com
   **Alt** no mapa para marcar onde você está.
7. **Calibrar ícones**: escolher um tipo de ícone, clicar **Iniciar calibração** e tocar no mapa
   onde ele fica (botão direito remove).
8. No PC com Chrome/Edge, **Flutuar sobre o jogo** (Document PiP) ou **Janela** para segundo monitor.

> A janela flutuante sobre o jogo só fica por cima em **Chrome/Edge no PC** (Document PiP).
> Em outros navegadores, use **Janela** ou abra `overlay.html?sanctum=<ID>`.

## Estrutura

```
data/sanctums.json   — lista de Santuários com URL dos mapas (fonte: aniimo.kr)
js/sanctums.js       — dataset embutido para o app (gerado de data/sanctums.json)
js/icons.js          — conjunto de ícones dos marcadores + camadas/cores
js/overlay.js        — engine do overlay: ícones, toggles, calibração, localização, PiP
js/gallery.js        — galeria de Santuários e abertura do overlay
css/style.css        — estilos
index.html           — galeria + overlay na mesma página
overlay.html         — página standalone do overlay (para janela flutuante/segundo monitor)
```

## Sobre a leitura de localização (como o site faz)

O site identifica o Santuário automaticamente (**"Detecção automática do minimapa"**): captura a
tela do jogo por **compartilhamento de tela do navegador** (`getDisplayMedia`) e analisa apenas
a área do minimapa localmente, comparando com os mapas conhecidos.

Este app implementa a mesma ideia de forma **manual e segura**: captura o minimapa via
`getDisplayMedia`, extrai o crop da área que você seleciona e pede para você confirmar qual
Santuário corresponde. A correspondência pixel-exata automática (como os detectores abaixo)
requer os arquivos de arte do jogo; aqui usamos a confirmação visual, que é robusta e não
depende de acesso ao jogo.

Projetos open source de terceiros (base para entender a mecânica):

- [Shinumino/aniimo-egg-heist-map-detector](https://github.com/Shinumino/aniimo-egg-heist-map-detector) —
  captura o mapa do jogo (tecla M) e faz correspondência de imagem com a arte dos mapas.
- [Mummykiller/Aniimo-sanctum-finder](https://github.com/Mummykiller/Aniimo-sanctum-finder) —
  captura a tela, detecta portas por máscara de cor HSV e compara geometria com `layouts.json`.

## Atualizar os mapas / ícones

1. Editar `data/sanctums.json` (ID, dificuldade, scene ID, URL do mapa).
2. Regerar `js/sanctums.js`:

   ```bash
   python3 -c "import json; d=json.load(open('data/sanctums.json')); \
   print('// gerado\nwindow.SANCTUMS_DATA = ' + json.dumps(d, ensure_ascii=False, indent=2) + ';')" > js/sanctums.js
   ```

3. Os ícones ficam em `js/icons.js` (URLs públicas servidas por aniimo.kr).

## Licença

MIT. Projeto fan-made, não oficial e não afiliado a Aniimo ou seus direitos autorais.
As imagens de mapa e ícones são propriedade de Aniimo e são servidas pelo site aniimo.kr.
