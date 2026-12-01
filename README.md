# Aniimo-MAP

Projeto **open source** de overlay de mapa para a **Operação: Roubo dos Ovos** do jogo **Aniimo**.

Abre o mapa do Santuário Aleatório atual em uma janela **quase transparente** que pode
flutuar sobre o jogo, para ver o mapa e o jogo ao mesmo tempo e se locomover com facilidade.

> **Sobre o site aniimo.kr (MOANIIMO):** o site [aniimo.kr/pt-br/palace-finder](https://aniimo.kr/pt-br/palace-finder)
> **não tem código aberto no Git** — não existe repositório público do MOANIIMO. O projeto
> aqui foi feito do zero, usando as **imagens públicas de mapa** que o próprio site serve.

## Funcionamento

- A galeria lista todos os **32 Santuários Aleatórios** (23 em uso + 9 não usados), com
  filtro por dificuldade e busca por número/ID da cena.
- Abrir um card leva ao **overlay**: um mapa com opacidade ajustável (quase transparente),
  zoom, rotação, arrasto e redimensionamento.
- **"Flutuar sobre o jogo"** usa o **Document Picture-in-Picture** (Chrome/Edge no PC) para
  manter a janela do mapa por cima do jogo.
- **"Janela grande"** abre o mesmo mapa em uma janela normal, para deixar no **segundo monitor**.

O overlay **não lê nem modifica arquivos ou a memória do jogo** — é apenas uma página web
que exibe a imagem do mapa servida publicamente pelo aniimo.kr.

## Como usar

1. Servir o diretório com qualquer servidor HTTP simples (ex.: `python3 -m http.server 8000`).
2. Abrir `http://localhost:8000/` no navegador.
3. Escolher um Santuário → **Abrir overlay**.
4. Ajustar **opacidade** (deixe mais transparente para ver o jogo por trás), **zoom** e **rotação**.
5. No PC com Chrome/Edge, clicar **Flutuar sobre o jogo** (Document PiP) ou **Janela** para
   abrir em uma janela grande no segundo monitor.

> A janela flutuante sobre o jogo só fica por cima em **Chrome/Edge no PC** (Document PiP).
> Em outros navegadores, use a opção "Janela" ou abra `overlay.html?sanctum=<ID>`.

## Estrutura

```
data/sanctums.json   — lista de Santuários com URL dos mapas (fonte: aniimo.kr)
js/sanctums.js       — dataset embutido para o app (gerado de data/sanctums.json)
js/overlay.js        — engine do overlay (opacidade, zoom, rotação, arrasto, Document PiP)
js/gallery.js        — galeria de Santuários e abertura do overlay
css/style.css        — estilos
index.html           — galeria + overlay na mesma página
overlay.html         — página standalone do overlay (para janela flutuante/segundo monitor)
```

## Atualizar os mapas

Os mapas são servidos por `aniimo.kr` e podem mudar. Para refletir atualizações:

1. Editar `data/sanctums.json` (ID, dificuldade, scene ID, URL do mapa).
2. Regerar `js/sanctums.js`:

   ```bash
   python3 -c "import json; d=json.load(open('data/sanctums.json')); \
   print('// gerado\nwindow.SANCTUMS_DATA = ' + json.dumps(d, ensure_ascii=False, indent=2) + ';')" > js/sanctums.js
   ```

## Sobre o reconhecimento de mapa (como o site faz)

O site identifica o Santuário automaticamente ("Detecção automática do minimapa"): ele
captura a tela do jogo por **compartilhamento de tela do navegador** (`getDisplayMedia`) e
analisa **apenas a área do minimapa** localmente, comparando a imagem capturada com os
mapas conhecidos (reconhecimento por correspondência de imagem / detecção de marcadores).

Projetos open source de terceiros que fazem algo parecido (base para entender a mecânica):

- [Shinumino/aniimo-egg-heist-map-detector](https://github.com/Shinumino/aniimo-egg-heist-map-detector) —
  captura o mapa do jogo (tecla M) e faz correspondência de imagem com a arte dos mapas do jogo.
- [Mummykiller/Aniimo-sanctum-finder](https://github.com/Mummykiller/Aniimo-sanctum-finder) —
  captura a tela, detecta portas por máscara de cor HSV e compara geometria com `layouts.json`.

Neste projeto, o overlay **não faz reconhecimento automático**: ele exibe o mapa escolhido
manualmente. O reconhecimento automático por compartilhamento de tela pode ser adicionado
como próxima etapa, usando a mesma abordagem (captura da área do minimapa + correspondência
com os mapas de `data/sanctums.json`).

## Licença

MIT. Projeto fan-made, não oficial e não afiliado a Aniimo ou seus direitos autorais.
As imagens de mapa são propriedade de Aniimo e são servidas pelo site aniimo.kr.
