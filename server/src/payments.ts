import { PAYMENTS_OPEN } from '../../src/game/cosmetics/catalog.ts';

/** The only part of the shop that is switched off. Everything around it already
 * runs: the catalogue, prices, ownership checks and handing over the items.
 * To open the shop, take the $LIQD payment here, return 'paid', and turn on
 * PAYMENTS_OPEN in the catalogue. */

export interface Order {
  wallet: string;
  items: readonly string[];
  /** In whole $LIQD, worked out by the server from the catalogue. */
  price: number;
}

export async function charge(_order: Order): Promise<'paid' | 'closed'> {
  if (!PAYMENTS_OPEN) return 'closed';
  throw new Error('No payment method is set up');
}
