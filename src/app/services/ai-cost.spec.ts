import { beforeEach, describe, expect, it } from 'vitest';
import { COST_KEY, CostLedger, addCall, costOf, emptyLedger, priceFor, readLedger } from './ai-cost';

describe('costOf', () => {
  it('räknar in och ut till listpriset för Claude Opus 5.5', () => {
    // 4 $ per miljon in, 20 $ per miljon ut.
    const cost = costOf('claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 500_000 });
    expect(cost).toEqual({ usd: 14, known: true });
  });

  it('räknar cachen till sina egna priser', () => {
    const cost = costOf('claude-opus-5-5', { cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 });
    expect(cost.usd).toBeCloseTo(5.2);
  });

  it('räknar det som saknas som noll', () => {
    expect(costOf('claude-opus-5-5', { input_tokens: null }).usd).toBe(0);
  });

  it('räknar en modell tabellen inte känner på standardpriset, och säger det', () => {
    const cost = costOf('claude-okand-9', { output_tokens: 1_000_000 });
    expect(cost).toEqual({ usd: 20, known: false });
  });

  it('känner igen en modell på början av namnet, men blandar inte ihop två', () => {
    expect(priceFor('claude-opus-5-5-fast')).toEqual(priceFor('claude-opus-5-5'));
    expect(priceFor('claude-opus-5')?.input).toBe(5);
    expect(priceFor('claude-opus-5-5')?.input).toBe(4);
  });
});

describe('addCall', () => {
  it('summerar totalt och per uppdrag', () => {
    let ledger = emptyLedger(1);
    ledger = addCall(ledger, 'list', 'claude-opus-5-5', { input_tokens: 2000, output_tokens: 3000 });
    ledger = addCall(ledger, 'list', 'claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 });
    ledger = addCall(ledger, 'break', 'claude-okand', { output_tokens: 100 });

    expect(ledger.calls).toBe(3);
    expect(ledger.input).toBe(4000);
    expect(ledger.output).toBe(4100);
    expect(ledger.tasks.list?.calls).toBe(2);
    expect(ledger.tasks.list?.usd).toBeCloseTo((4000 * 4 + 4000 * 20) / 1e6);
    expect(ledger.guessed).toBe(1);
    expect(ledger.since).toBe(1);
  });
});

describe('readLedger', () => {
  it('läser tillbaka det den sparat', () => {
    const ledger = addCall(emptyLedger(5), 'intro', 'claude-opus-5-5', { input_tokens: 10, output_tokens: 20 });
    expect(readLedger(JSON.parse(JSON.stringify(ledger)))).toEqual(ledger);
  });

  it('gör noll av det den inte känner igen', () => {
    expect(readLedger('skräp')).toBeNull();
    const read = readLedger({ calls: -3, usd: 'mycket', tasks: { list: { calls: 2 }, okänd: { calls: 9 } } })!;
    expect(read.calls).toBe(0);
    expect(read.usd).toBe(0);
    expect(read.tasks).toEqual({ list: { calls: 2, input: 0, output: 0, cached: 0, usd: 0 } });
  });
});

describe('CostLedger', () => {
  beforeEach(() => localStorage.clear());

  it('sparar räknaren under en egen nyckel, och börjar om från noll', () => {
    const ledger = new CostLedger();
    const cost = ledger.add('list', 'claude-opus-5-5', { output_tokens: 50_000 });

    expect(cost.usd).toBeCloseTo(1);
    expect(new CostLedger().ledger.usd).toBeCloseTo(1);
    expect(localStorage.getItem(COST_KEY)).not.toBeNull();

    ledger.reset();
    expect(new CostLedger().ledger.calls).toBe(0);
  });
});
