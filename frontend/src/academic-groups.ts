import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Api, errorMessage, formValues, type Institution } from './api';
import { statusLabel, type AcademicItem, type AcademicKind } from './models';

const childKind: Partial<Record<AcademicKind, AcademicKind>> = {
  CLASS: 'SECTION', DEPARTMENT: 'COURSE', COURSE: 'YEAR', YEAR: 'SEMESTER',
};
const parentKind: Partial<Record<AcademicKind, AcademicKind>> = {
  SECTION: 'CLASS', COURSE: 'DEPARTMENT', YEAR: 'COURSE', SEMESTER: 'YEAR',
};
const kindPlural: Record<AcademicKind, string> = {
  CLASS: 'Classes', SECTION: 'Sections', DEPARTMENT: 'Departments',
  COURSE: 'Courses', YEAR: 'Years', SEMESTER: 'Semesters',
};
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

type GroupRow = { item: AcademicItem; depth: number; children: number };

@Component({
  selector: 'app-academic-groups',
  standalone: true,
  templateUrl: './academic-groups.html',
})
export class AcademicGroups {
  private readonly api = inject(Api);
  readonly institutionType = input.required<Institution['type']>();
  readonly items = input.required<AcademicItem[]>();
  readonly loading = input(false);
  readonly saved = output<void>();
  readonly label = statusLabel;
  readonly childKind = childKind;
  readonly kindPlural = kindPlural;
  readonly expanded = signal(new Set<string>());
  readonly pageSize = 10;
  readonly requestedPage = signal(1);
  readonly editing = signal<AcademicItem | null>(null);
  readonly editorOpen = signal(false);
  readonly formKind = signal<AcademicKind | null>(null);
  readonly formParentId = signal('');
  readonly formError = signal('');
  readonly notice = signal('');
  readonly saving = signal(false);

  readonly kinds = computed<AcademicKind[]>(() => this.institutionType() === 'SCHOOL'
    ? ['CLASS', 'SECTION'] : ['DEPARTMENT', 'COURSE', 'YEAR', 'SEMESTER']);
  readonly counts = computed(() => this.kinds().map(kind => ({
    kind, value: this.items().filter(item => item.kind === kind).length,
  })));
  readonly kind = computed(() => this.formKind() ?? this.kinds()[0]);
  readonly requiredParent = computed(() => parentKind[this.kind()]);
  readonly parentOptions = computed(() => this.items()
    .filter(item => item.kind === this.requiredParent())
    .sort((a, b) => naturalOrder.compare(a.label, b.label)));
  readonly numeric = computed(() => this.kind() === 'YEAR' || this.kind() === 'SEMESTER');

  private readonly childrenByParent = computed(() => {
    const groups = new Map<string | undefined, AcademicItem[]>();
    for (const item of this.items()) {
      const children = groups.get(item.parentId) ?? [];
      children.push(item);
      groups.set(item.parentId, children);
    }
    for (const children of groups.values()) {
      children.sort((a, b) => naturalOrder.compare(this.groupName(a), this.groupName(b)));
    }
    return groups;
  });
  readonly roots = computed(() => this.childrenByParent().get(undefined) ?? []);
  readonly lastPage = computed(() => Math.max(1, Math.ceil(this.roots().length / this.pageSize)));
  readonly page = computed(() => Math.min(this.requestedPage(), this.lastPage()));
  readonly rows = computed(() => {
    const groups = this.childrenByParent();
    const expanded = this.expanded();
    const rows: GroupRow[] = [];
    const add = (item: AcademicItem, depth: number) => {
      const children = groups.get(item.id) ?? [];
      rows.push({ item, depth, children: children.length });
      if (expanded.has(item.id)) children.forEach(child => add(child, depth + 1));
    };
    const start = (this.page() - 1) * this.pageSize;
    this.roots().slice(start, start + this.pageSize).forEach(item => add(item, 0));
    return rows;
  });

  groupName(item: AcademicItem): string {
    return item.name ?? `${this.label(item.kind)} ${item.number}`;
  }

  toggle(id: string) {
    this.expanded.update(previous => {
      const result = new Set(previous);
      if (result.has(id)) result.delete(id);
      else result.add(id);
      return result;
    });
  }

  openEditor(dialog: HTMLDialogElement, editing?: AcademicItem, parent?: AcademicItem) {
    this.editing.set(editing ?? null);
    this.formKind.set(editing?.kind ?? (parent ? childKind[parent.kind] ?? null : null));
    this.formParentId.set(parent?.id ?? '');
    this.formError.set('');
    this.editorOpen.set(true);
    dialog.showModal();
    requestAnimationFrame(() => {
      if (dialog.open) dialog.querySelector('input')?.focus();
    });
  }

  changeKind(event: Event) {
    this.formKind.set((event.target as HTMLSelectElement).value as AcademicKind);
    this.formParentId.set('');
  }

  closeOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement) {
    if (event.target === dialog && !this.saving()) dialog.close();
  }

  editorClosed(dialog: HTMLDialogElement) {
    if (!dialog.open) this.editorOpen.set(false);
  }

  async save(event: SubmitEvent, dialog: HTMLDialogElement) {
    const form = event.currentTarget as HTMLFormElement;
    const values = formValues(event);
    const editing = this.editing();
    const kind = this.kind();
    const parentId = !editing && this.requiredParent() ? String(values['parentId'] ?? '') : '';
    const body = {
      kind,
      ...(this.numeric() ? { number: Number(values['number']) } : { name: values['name'] }),
      ...(parentId ? { parentId } : {}),
    };
    this.saving.set(true);
    this.formError.set('');
    try {
      await this.api.request(editing ? `/institution/academics/${editing.id}` : '/institution/academics', {
        method: editing ? 'PATCH' : 'POST', body,
      });
      if (parentId) {
        const expanded = new Set(this.expanded());
        const items = this.items();
        for (let id: string | undefined = parentId; id; id = items.find(item => item.id === id)?.parentId) {
          expanded.add(id);
        }
        this.expanded.set(expanded);
      }
      this.notice.set(`${this.label(kind)} ${editing ? 'updated' : 'added'}.`);
      dialog.close();
      form.reset();
      this.saved.emit();
    } catch (error) { this.formError.set(errorMessage(error)); }
    finally { this.saving.set(false); }
  }
}
