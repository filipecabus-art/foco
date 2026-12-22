# Foco

Organização pessoal e de projetos da WGS: agenda, entrada, quadro, projetos, revisão semanal, hábitos e projetos compartilhados com a equipe.

O site é só a interface. Os dados ficam no Supabase, protegidos por login: cada pessoa vê os próprios dados e os projetos compartilhados da equipe. A chave que aparece no código é a chave pública do Supabase, feita para ficar no navegador.

## App no celular

O Foco pode ser instalado como app: no iPhone, abra o site no Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início". O `manifest.webmanifest` e os ícones em `icons/` cuidam do nome, do ícone e da abertura em tela cheia.

## Conector MCP

`supabase/functions/foco-mcp` é um conector MCP (Edge Function do Supabase) para usar o Foco a partir de uma IA: ver o resumo do dia, listar tarefas e projetos, criar, concluir e mudar tarefas. Ele só responde a quem tem a chave privada no endereço; o código guarda apenas o hash dela. Não apaga nada e não grava se os dados do servidor parecerem os de exemplo.
