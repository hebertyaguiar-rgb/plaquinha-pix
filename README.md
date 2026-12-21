# Gerador de plaquinha PIX (impressão 3D)

Site que monta a plaquinha **"Pague com PIX"** pronta para imprimir em 3D.
Você digita a chave PIX (ou cola o "PIX copia e cola", ou um link) e o nome, vê a prévia e baixa um **3MF pronto para o Bambu Studio**, já com as cores e configurações do modelo original.

**Usar agora:** https://hebertyaguiar-rgb.github.io/plaquinha-pix/

## Como usar
1. Escolha o que vai no QR code: chave PIX, PIX copia e cola ou link/texto.
2. Ajuste o texto de cima ("Pague com") e o texto de baixo (1 ou 2 linhas).
3. Teste o QR de conferência com o app do seu banco.
4. Clique em **Baixar 3MF para o Bambu Studio**, abra no Bambu Studio, fatie e imprima.

Dicas:
- Contraste é tudo: o celular lê pelo claro e escuro, não pela cor. Com fundo claro, use a opção **"Cor do QR: filamento separado"** e um filamento escuro (preto ou marrom) para o QR. Dourado sobre branco costuma não ler.
- Teste a primeira impressão com o app do banco.
- O site mostra o tamanho de cada quadradinho do QR. Acima de 1,1 mm imprime bem.
- Tudo roda no seu navegador: a chave PIX não é enviada para nenhum servidor.

## Créditos
- Placa base: [**"Pague com PIX QR Code – Editável"**](https://makerworld.com/models/1195169), por **Matheus Fontes** (MakerWorld), licença [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.pt_BR).
- O modelo de Matheus usa como base o [**"Base for plates – version 1"**](https://makerworld.com/en/models/1511844-base-for-plates-version-1).
- Este projeto é uma **adaptação**: o gerador troca o QR code e os textos automaticamente. A geometria da placa (fundo, moldura e logo) vem do modelo original, sem alterações.
- Fonte: Liberation Sans Bold (SIL Open Font License 1.1).
- Bibliotecas: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), [opentype.js](https://github.com/opentypejs/opentype.js) (MIT), [earcut](https://github.com/mapbox/earcut) (ISC), [JSZip](https://github.com/Stuk/jszip) (MIT).

## Licença
- Placa (geometria e arquivos 3MF gerados): **CC BY-SA 4.0**, igual ao modelo original. Veja `LICENSE-PLACA.md`.
- Código do site (`index.html`, `core.js`): **MIT**. Veja `LICENSE`.

## Estrutura
Todos os arquivos ficam na raiz do repositório:
- `index.html`: a página
- `core.js`: monta o código PIX, o QR em 3D, os textos em 3D e o arquivo 3MF
- `dados.js`: peças fixas da placa, arquivos-modelo do 3MF e a fonte
- `qrcode.js`, `earcut.min.js`, `opentype.min.js`, `jszip.min.js`: bibliotecas
