import { Pipe, PipeTransform } from '@angular/core';
import { formatWhen, WhenFormat } from '../util/present';

/** `{{ at | when }}` -> `5 Dec 2026, 2:40 pm`; `| when: 'date'` -> `5 Dec 2026`; `| when: 'time'` -> `2:40 pm`. */
@Pipe({ name: 'when' })
export class WhenPipe implements PipeTransform {
  transform(value: string | Date | null | undefined, format: WhenFormat = 'datetime'): string {
    return formatWhen(value, format);
  }
}
