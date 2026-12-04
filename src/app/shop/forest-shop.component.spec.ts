import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ForestShopComponent } from './forest-shop.component';

describe('ForestShopComponent', () => {
  let component: ForestShopComponent;
  let fixture: ComponentFixture<ForestShopComponent>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(ForestShopComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
