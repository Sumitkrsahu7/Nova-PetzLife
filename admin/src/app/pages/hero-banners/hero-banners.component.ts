import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AdminGrowthService } from '../../core/services/admin-growth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-hero-banners',
  standalone: true,
  imports: [CommonModule, FormsModule, BackButtonComponent],
  template: `
    <div class="admin-page">
      <div class="page-header">
        <div>
          <app-back-button></app-back-button>
          <h1>Hero &amp; Promotional Banner Management</h1>
          <p class="subtitle">Control all storefront hero &amp; promo slides, images, CTA links, ordering, and visibility.</p>
        </div>
      </div>

      <div *ngIf="successMsg" class="alert alert-success">{{ successMsg }}</div>
      <div *ngIf="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

      <section class="panel-card">
        <h2>{{ editingId ? 'Edit Banner' : 'Add New Banner' }}</h2>
        <form (ngSubmit)="saveBanner()" class="form-grid">
          <div class="form-field">
            <label>Headline Line 1 *</label>
            <input type="text" [(ngModel)]="form.title" name="title" required placeholder="Happy pets," />
          </div>
          <div class="form-field">
            <label>Headline Line 2</label>
            <input type="text" [(ngModel)]="form.subtitle" name="subtitle" placeholder="happy life" />
          </div>
          <div class="form-field full">
            <label>Description</label>
            <input type="text" [(ngModel)]="form.description" name="description" placeholder="Food, toys, treats & essentials..." />
          </div>
          <div class="form-field">
            <label>Desktop Image URL *</label>
            <div class="upload-row">
              <input type="text" [(ngModel)]="form.imageUrl" name="imageUrl" required placeholder="https://... or upload an image" />
              <label class="btn-upload" [class.disabled]="isUploadingDesktop">
                {{ isUploadingDesktop ? 'Uploading...' : 'Upload' }}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" (change)="onImageSelected($event, 'desktop')" [disabled]="isUploadingDesktop" hidden />
              </label>
            </div>
            <img *ngIf="form.imageUrl" [src]="form.imageUrl" alt="Desktop banner preview" class="form-thumb" (error)="onPreviewError($event)" />
          </div>
          <div class="form-field">
            <label>Mobile Image URL (Optional)</label>
            <div class="upload-row">
              <input type="text" [(ngModel)]="form.mobileImageUrl" name="mobileImageUrl" placeholder="https://... or upload an image" />
              <label class="btn-upload" [class.disabled]="isUploadingMobile">
                {{ isUploadingMobile ? 'Uploading...' : 'Upload' }}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" (change)="onImageSelected($event, 'mobile')" [disabled]="isUploadingMobile" hidden />
              </label>
            </div>
            <img *ngIf="form.mobileImageUrl" [src]="form.mobileImageUrl" alt="Mobile banner preview" class="form-thumb" (error)="onPreviewError($event)" />
          </div>
          <div class="form-field">
            <label>CTA Text *</label>
            <input type="text" [(ngModel)]="form.ctaText" name="ctaText" required placeholder="Shop all" />
          </div>
          <div class="form-field">
            <label>CTA Destination *</label>
            <input type="text" [(ngModel)]="form.ctaDestination" name="ctaDestination" required placeholder="/shop?view=all" />
          </div>
          <div class="form-field">
            <label>Theme Style</label>
            <select [(ngModel)]="form.themeKey" name="themeKey">
              <option value="slide-main">Warm Cream (Main Hero)</option>
              <option value="promo-dogs">Sage Green (Dog Promo)</option>
              <option value="promo-cats">Blush Cream (Cat Promo)</option>
            </select>
          </div>
          <div class="form-field">
            <label>Display Order</label>
            <input type="number" [(ngModel)]="form.displayOrder" name="displayOrder" />
          </div>
          <div class="form-field checkbox-row">
            <label><input type="checkbox" [(ngModel)]="form.isActive" name="isActive" /> Active on Storefront</label>
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary" [disabled]="isSaving || isUploadingDesktop || isUploadingMobile">{{ editingId ? 'Update Banner' : 'Create Banner' }}</button>
            <button *ngIf="editingId" type="button" class="btn-secondary" (click)="resetForm()">Cancel</button>
          </div>
        </form>
      </section>

      <section class="panel-card" style="margin-top: 1.25rem;">
        <h2>Configured Banners ({{ banners.length }})</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Preview</th>
                <th>Title &amp; CTA</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let b of banners; let i = index">
                <td>
                  <div class="order-btns">
                    <button type="button" class="btn-sm" [disabled]="i === 0" (click)="move(i, -1)">↑</button>
                    <span>{{ b.displayOrder }}</span>
                    <button type="button" class="btn-sm" [disabled]="i === banners.length - 1" (click)="move(i, 1)">↓</button>
                  </div>
                </td>
                <td><img [src]="b.imageUrl" alt="" class="thumb" /></td>
                <td>
                  <strong>{{ b.title }} {{ b.subtitle }}</strong><br />
                  <small>{{ b.ctaText }} → <code>{{ b.ctaDestination }}</code></small>
                </td>
                <td><span class="status-pill" [class.active]="b.isActive">{{ b.isActive ? 'Active' : 'Inactive' }}</span></td>
                <td class="actions-cell">
                  <button type="button" class="btn-sm" (click)="edit(b)">Edit</button>
                  <button type="button" class="btn-sm" (click)="toggle(b.id)">{{ b.isActive ? 'Deactivate' : 'Activate' }}</button>
                  <button type="button" class="btn-sm danger" (click)="remove(b.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .admin-page { padding: 0.5rem; max-width: 98%; margin: 0 auto; }
    .page-header { margin-bottom: 1.25rem; h1 { margin: 0.35rem 0 0.25rem; font-size: 1.55rem; color: #155C3B; } .subtitle { margin: 0; color: #64748B; font-size: 0.9rem; } }
    .alert { padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-weight: 600; }
    .alert-success { background: #E7F5E9; color: #155C3B; }
    .alert-error { background: #FEE2E2; color: #991B1B; }
    .panel-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 14px; padding: 1.25rem; h2 { margin: 0 0 1rem; font-size: 1.1rem; } }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0.85rem; }
    .form-field { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; &.full { grid-column: 1 / -1; } &.checkbox-row { justify-content: center; }
      label { font-size: 0.82rem; font-weight: 700; color: #334155; }
      input, select { width: 100%; box-sizing: border-box; padding: 0.55rem 0.75rem; border: 1px solid #CBD5E1; border-radius: 8px; } }
    .form-actions { display: flex; gap: 0.75rem; }
    .btn-primary { background: #248B58; color: #FFF; border: none; padding: 0.6rem 1.2rem; border-radius: 8px; font-weight: 700; cursor: pointer; }
    .btn-secondary { background: #F1F5F9; color: #1E293B; border: 1px solid #CBD5E1; padding: 0.6rem 1rem; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .upload-row { display: flex; gap: 0.5rem; align-items: center; input { flex: 1; min-width: 0; } }
    .btn-upload { display: inline-flex; align-items: center; justify-content: center; background: #F1F5F9; color: #155C3B; border: 1px solid #CBD5E1; padding: 0.55rem 0.85rem; border-radius: 8px; font-size: 0.82rem; font-weight: 700; cursor: pointer; white-space: nowrap; &:hover { background: #E2E8F0; } &.disabled { opacity: 0.6; cursor: not-allowed; } }
    .form-thumb { margin-top: 0.35rem; width: 120px; height: 68px; object-fit: cover; border-radius: 8px; border: 1px solid #E2E8F0; background: #F8FAFC; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem;
      th, td { text-align: left; padding: 0.65rem 0.75rem; border-bottom: 1px solid #E2E8F0; }
      th { background: #F8FAFC; color: #475569; } }
    .thumb { width: 72px; height: 48px; object-fit: cover; border-radius: 6px; border: 1px solid #E2E8F0; }
    .order-btns { display: inline-flex; align-items: center; gap: 0.35rem; }
    .status-pill { padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; background: #F1F5F9; color: #64748B; &.active { background: #DCFCE7; color: #166534; } }
    .actions-cell { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .btn-sm { padding: 0.3rem 0.6rem; border-radius: 6px; border: 1px solid #CBD5E1; background: #FFF; font-size: 0.78rem; font-weight: 600; cursor: pointer; &.danger { color: #DC2626; border-color: #FECACA; } }
  `]
})
export class HeroBannersComponent implements OnInit {
  banners: any[] = [];
  editingId: number | null = null;
  isSaving = false;
  isUploadingDesktop = false;
  isUploadingMobile = false;
  successMsg = '';
  errorMsg = '';

  form: any = {
    title: '', subtitle: '', description: '', imageUrl: 'assets/images/shop/promo-dog.jpg',
    mobileImageUrl: '', ctaText: 'Shop now', ctaDestination: '/shop',
    themeKey: 'slide-main', displayOrder: 4, isActive: true
  };

  constructor(private growthService: AdminGrowthService, private http: HttpClient) { }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.growthService.getBanners().subscribe({ next: res => { this.banners = res?.data || []; } });
  }

  onImageSelected(event: Event, target: 'desktop' | 'mobile'): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;

    this.errorMsg = '';
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (file.type && !allowed.includes(file.type.toLowerCase())) {
      this.errorMsg = 'Only JPG, PNG, WEBP, and GIF images are allowed.';
      input.value = '';
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      this.errorMsg = 'Image size must be 5 MB or less.';
      input.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    if (target === 'desktop') this.isUploadingDesktop = true;
    else this.isUploadingMobile = true;

    this.http.post<any>(`${environment.apiUrl}/admin/media/upload`, formData).subscribe({
      next: res => {
        if (target === 'desktop') this.isUploadingDesktop = false;
        else this.isUploadingMobile = false;
        const url = res?.data?.url;
        if (url) {
          if (target === 'desktop') this.form.imageUrl = url;
          else this.form.mobileImageUrl = url;
          this.successMsg = `${target === 'desktop' ? 'Desktop' : 'Mobile'} banner image uploaded.`;
        } else {
          this.errorMsg = res?.message || 'Upload succeeded without image URL.';
        }
        input.value = '';
      },
      error: err => {
        if (target === 'desktop') this.isUploadingDesktop = false;
        else this.isUploadingMobile = false;
        this.errorMsg = err?.error?.message || 'Image upload failed.';
        input.value = '';
      }
    });
  }

  onPreviewError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }

  saveBanner(): void {
    this.isSaving = true;
    const req$ = this.editingId
      ? this.growthService.updateBanner(this.editingId, this.form)
      : this.growthService.createBanner(this.form);
    req$.subscribe({
      next: () => {
        this.isSaving = false;
        this.successMsg = this.editingId ? 'Banner updated.' : 'Banner created.';
        this.resetForm();
        this.load();
      },
      error: err => { this.isSaving = false; this.errorMsg = err?.error?.message || 'Save failed'; }
    });
  }

  edit(b: any): void {
    this.editingId = b.id;
    this.form = { ...b };
  }

  resetForm(): void {
    this.editingId = null;
    this.form = {
      title: '', subtitle: '', description: '', imageUrl: 'assets/images/shop/promo-dog.jpg',
      mobileImageUrl: '', ctaText: 'Shop now', ctaDestination: '/shop',
      themeKey: 'slide-main', displayOrder: this.banners.length + 1, isActive: true
    };
  }

  toggle(id: number): void {
    this.errorMsg = '';
    this.growthService.toggleBanner(id).subscribe({
      next: () => this.load(),
      error: err => { this.errorMsg = err?.error?.message || 'Failed to update banner status'; }
    });
  }

  move(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.banners.length) return;
    this.errorMsg = '';
    const copy = [...this.banners];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    this.growthService.reorderBanners(copy.map(b => b.id)).subscribe({
      next: () => {
        this.successMsg = 'Banner hierarchy updated.';
        setTimeout(() => { this.successMsg = ''; }, 3000);
        this.load();
      },
      error: err => { this.errorMsg = err?.error?.message || 'Failed to reorder banners'; }
    });
  }

  remove(id: number): void {
    if (!confirm('Delete this banner permanently?')) return;
    this.errorMsg = '';
    this.growthService.deleteBanner(id).subscribe({
      next: () => this.load(),
      error: err => { this.errorMsg = err?.error?.message || 'Failed to delete banner'; }
    });
  }
}
