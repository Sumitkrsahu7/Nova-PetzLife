import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

export interface BrandItem {
  id?: number;
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  isActive?: boolean;
}

@Component({
  selector: 'app-brands',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './brands.component.html',
  styleUrls: ['./brands.component.scss']
})
export class BrandsComponent implements OnInit {
  brands: BrandItem[] = [];
  filteredBrands: BrandItem[] = [];
  searchQuery: string = '';
  isLoading: boolean = true;

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.loadBrands();
  }

  loadBrands(): void {
    this.isLoading = true;
    this.http.get<any>(`${environment.apiUrl}/brands`).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data && res.data.length > 0) {
          this.brands = res.data;
        } else {
          this.brands = this.getFallbackBrands();
        }
        this.filterBrands();
      },
      error: () => {
        this.isLoading = false;
        this.brands = this.getFallbackBrands();
        this.filterBrands();
      }
    });
  }

  filterBrands(): void {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) {
      this.filteredBrands = [...this.brands];
    } else {
      this.filteredBrands = this.brands.filter(b =>
        b.name.toLowerCase().includes(q) || (b.description && b.description.toLowerCase().includes(q))
      );
    }
  }

  getFallbackBrands(): BrandItem[] {
    return [];
  }
}
