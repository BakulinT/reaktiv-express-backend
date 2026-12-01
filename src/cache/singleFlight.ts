/**
 * Защита от одновременного выполнения одинаковых запросов в пределах экземпляра.
 * Всплеск идентичных запросов приводит к одному обращению к Kimi, остальные
 * ожидают тот же результат.
 */
export class SingleFlight {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = task().finally(() => {
      this.inFlight.delete(key);
    });

    this.inFlight.set(key, promise);
    return promise;
  }
}
