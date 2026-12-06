import type { KimiClient } from '../kimi/client.js';
import type { PackagingClass } from '../kimi/response.js';

export interface ReagentSearchServiceOptions {
  kimi: KimiClient;
}

/**
 * Оркестратор определения группы упаковки: делегирует совместный анализ
 * всего списка реактивов клиенту Kimi.
 */
export class ReagentSearchService {
  constructor(private readonly options: ReagentSearchServiceOptions) {}

  /**
   * Определяет единую рекомендуемую группу упаковки для всего списка реактивов.
   * Возвращает "Нет упаковки", если группу определить не удалось.
   */
  search(query: string): Promise<PackagingClass> {
    return this.options.kimi.findPackagingClass(query);
  }
}
