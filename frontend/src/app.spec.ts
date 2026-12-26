import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Api, type Account } from './api';
import { App } from './app';

describe('Admissions application shell', () => {
  it('renders a main heading', () => {
    TestBed.overrideProvider(Api, { useValue: { user: () => null, restore: vi.fn().mockResolvedValue(false) } });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('main h1')?.textContent?.trim()).toBe('Sign in or register');
    expect(element.querySelector('.desktop-sidebar nav')?.textContent).toContain('Student lookup');
  });

  it('opens the student records page from the applicant sidebar', async () => {
    const user: Account = {
      id: 'parent', name: 'Test Parent', email: 'parent@example.test',
      role: 'APPLICANT', isActive: true, institution: null,
    };
    const request = vi.fn().mockResolvedValue({ items: [], hasMore: false, total: 0 });
    TestBed.overrideProvider(Api, { useValue: { user: () => user, request, restore: vi.fn().mockResolvedValue(true) } });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const navigation = element.querySelector('.desktop-sidebar nav');
    const students = [...navigation!.querySelectorAll('button')].find((button) => button.textContent.includes('My students'));

    expect(navigation?.textContent).not.toContain('Institution registrations');
    students!.click();
    fixture.detectChanges();

    expect(element.querySelector('main h1')?.textContent?.trim()).toBe('My students');
    expect(students?.getAttribute('aria-current')).toBe('page');
    expect(request).toHaveBeenCalledWith('/applicant/students?page=1&limit=10');
  });
});
