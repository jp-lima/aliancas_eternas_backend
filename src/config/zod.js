import { z } from 'zod';
import { ptBR } from 'zod/locales';

// Configura as mensagens de validacao do Zod em portugues do Brasil.
// Importe `z` deste modulo em vez de 'zod' para manter o locale aplicado.
z.config(ptBR());

export { z };
