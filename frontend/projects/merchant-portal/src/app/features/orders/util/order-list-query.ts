import { ParamMap, Params } from '@angular/router';
import {
  ORDER_STATUSES,
  OrderQuery,
  OrderStatus,
  SandboxFilter,
} from '../../../core/models/order.model';

/** Page size of the orders list. */
export const ORDERS_PAGE_SIZE = 20;

/** PENDING rows are short-lived placeholders the merchant never needs to filter by. */
export const FILTERABLE_STATUSES: readonly OrderStatus[] = ORDER_STATUSES.filter(
  (status) => status !== 'PENDING',
);

export const SANDBOX_FILTERS: readonly { value: SandboxFilter; label: string }[] = [
  { value: 'live', label: 'Live orders' },
  { value: 'sandbox', label: 'Test orders' },
  { value: 'all', label: 'Live and test orders' },
];

/** What the filter bar shows. Empty strings mean "no filter". */
export interface OrderFilters {
  status: OrderStatus | '';
  search: string;
  sandbox: SandboxFilter;
  /** yyyy-MM-dd or empty. */
  from: string;
  /** yyyy-MM-dd or empty. */
  to: string;
}

export const NO_FILTERS: OrderFilters = {
  status: '',
  search: '',
  sandbox: 'live',
  from: '',
  to: '',
};

export interface OrdersListState {
  filters: OrderFilters;
  /** Zero-based. The URL carries it one-based. */
  page: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const FILTER_KEYS = Object.keys(NO_FILTERS) as (keyof OrderFilters)[];

/** Reads the list state from URL query parameters, ignoring values that are not valid. */
export function stateFromParams(params: ParamMap): OrdersListState {
  const status = params.get('status');
  const sandbox = params.get('sandbox');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const page = Number(params.get('page'));

  return {
    filters: {
      status: FILTERABLE_STATUSES.find((candidate) => candidate === status) ?? '',
      search: params.get('search')?.trim() ?? '',
      sandbox: SANDBOX_FILTERS.find((candidate) => candidate.value === sandbox)?.value ?? 'live',
      from: ISO_DATE.test(from) ? from : '',
      to: ISO_DATE.test(to) ? to : '',
    },
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
  };
}

/** Query parameters for the URL. Defaults are left out so the plain list keeps a clean address. */
export function paramsFromState({ filters, page }: OrdersListState): Params {
  return {
    status: filters.status || null,
    search: filters.search.trim() || null,
    sandbox: filters.sandbox === NO_FILTERS.sandbox ? null : filters.sandbox,
    from: filters.from || null,
    to: filters.to || null,
    page: page > 0 ? page + 1 : null,
  };
}

export function toOrderQuery({ filters, page }: OrdersListState): OrderQuery {
  return {
    status: filters.status || undefined,
    search: filters.search || undefined,
    sandbox: filters.sandbox,
    from: filters.from || undefined,
    to: filters.to || undefined,
    page,
    size: ORDERS_PAGE_SIZE,
  };
}

export function sameFilters(a: OrderFilters, b: OrderFilters): boolean {
  return FILTER_KEYS.every((key) => a[key] === b[key]);
}

export function hasActiveFilters(filters: OrderFilters): boolean {
  return !sameFilters(filters, NO_FILTERS);
}

/** How many filters differ from the defaults; the search box is counted too. Shown on the "Filters" button. */
export function activeFilterCount(filters: OrderFilters, includeSearch = true): number {
  return FILTER_KEYS.filter(
    (key) => (includeSearch || key !== 'search') && filters[key] !== NO_FILTERS[key],
  ).length;
}

/** "Showing 1 to 20 of 45 orders", "Showing 1 of 1 order"; empty when there is nothing to show. */
export function resultsSummary(page: {
  page: number;
  size: number;
  totalElements: number;
  numberOfItems: number;
}): string {
  const { totalElements, numberOfItems } = page;
  if (totalElements === 0 || numberOfItems === 0) {
    return '';
  }
  const noun = totalElements === 1 ? 'order' : 'orders';
  const first = page.page * page.size + 1;
  const last = first + numberOfItems - 1;
  if (first === 1 && last === totalElements) {
    return totalElements === 1 ? 'Showing 1 order' : `Showing all ${totalElements} ${noun}`;
  }
  return `Showing ${first} to ${last} of ${totalElements} ${noun}`;
}

/** Today's date in Sri Lanka as yyyy-MM-dd, the latest day a date filter can ask for. */
export function todayInColombo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
