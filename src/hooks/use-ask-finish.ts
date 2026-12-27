import { VARIANTS, type Variant } from '@/api/schemas';
import { useCheckServerHas } from '@/hooks/use-server-version';
import { ANY_FINISH } from '@/utils/finish';
import { pick } from '@/utils/pick';

/**
 * Asks which finish a planned binder or deck wants of a card, any finish
 * first. Resolves to null if cancelled. On a server that would ignore the
 * answer (before 1.67.1) it does not ask, and any finish it is.
 */
export function useAskFinish() {
  const serverHas = useCheckServerHas();
  return async (cardName: string): Promise<{ variant: Variant | null } | null> => {
    if (!(await serverHas('planned-finish'))) return { variant: null };
    const index = await pick(`Which finish of ${cardName}?`, [ANY_FINISH, ...VARIANTS]);
    return index === null ? null : { variant: VARIANTS[index - 1] ?? null };
  };
}
