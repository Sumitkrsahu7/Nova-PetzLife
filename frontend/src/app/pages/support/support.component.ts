import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { SupportService, StoreInfo, FaqItem, SupportTicket, CreateInquiryPayload } from '../../core/services/support.service';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

@Component({
  selector: 'app-support',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './support.component.html',
  styleUrls: ['./support.component.scss']
})
export class SupportComponent implements OnInit {
  storeInfo: StoreInfo | null = null;
  faqs: FaqItem[] = [];
  openFaqIndex: number | null = 0; // First FAQ open by default
  faqSearchQuery: string = '';
  selectedFaqCategory: string = 'ALL';
  whatsappUrl: string = '';
  contactInfo: any = null;

  inquiryForm: CreateInquiryPayload = {
    name: '',
    email: '',
    phone: '',
    orderNumber: '',
    subject: '',
    message: '',
    priority: 'MEDIUM'
  };

  isSubmitting = false;
  submittedTicket: SupportTicket | null = null;
  errorMessage = '';
  successMessage = '';

  // My Support Tickets (authenticated customer history)
  myTickets: SupportTicket[] = [];
  isLoadingMyTickets = false;
  myTicketsError = '';

  // Track Ticket Section
  searchTicketNumber = '';
  searchAccessSecret = '';
  isTrackingTicket = false;
  trackedTicket: SupportTicket | null = null;
  ticketSearchError = '';
  replyMessageText = '';
  isSendingReply = false;

  // Delete Account Modal
  showDeleteAccountModal = false;
  isDeletingAccount = false;
  deleteErrorMessage = '';

  constructor(
    private supportService: SupportService,
    private authService: AuthService,
    private http: HttpClient,
    private router: Router
  ) {}

  get isLoggedIn(): boolean {
    return this.authService.isAuthenticated();
  }

  openDeleteAccountModal(): void {
    this.deleteErrorMessage = '';
    this.showDeleteAccountModal = true;
  }

  closeDeleteAccountModal(): void {
    this.showDeleteAccountModal = false;
  }

  confirmDeleteAccount(): void {
    this.isDeletingAccount = true;
    this.deleteErrorMessage = '';

    this.http.delete<any>(`${environment.apiUrl}/customer/account`).subscribe({
      next: () => {
        this.isDeletingAccount = false;
        this.showDeleteAccountModal = false;
        this.authService.logout();
        this.router.navigate(['/login'], { queryParams: { deleted: 'true' } });
      },
      error: err => {
        this.isDeletingAccount = false;
        this.deleteErrorMessage = err.error?.message || 'Failed to delete account. Please try again or contact store support.';
      }
    });
  }

  ngOnInit(): void {
    this.supportService.getStoreInfo().subscribe({
      next: res => {
        if (res?.success && res.data) {
          this.storeInfo = res.data;
        }
      }
    });

    this.supportService.getFaqs().subscribe({
      next: res => {
        if (res?.success && res.data) {
          const list = [...res.data];
          if (!list.some(f => f.question?.toLowerCase().includes('delete account'))) {
            list.push({
              category: 'Account & Privacy',
              question: 'How do I request deletion of my account and personal data?',
              answer: 'You can permanently delete your customer account at any time on this Help & FAQs page under Privacy & Account Deletion, or by contacting our store desk directly.'
            });
          }
          this.faqs = list;
        }
      }
    });

    this.supportService.getContactInfo().subscribe({
      next: res => {
        if (res?.success && res.data) {
          this.contactInfo = res.data;
          if (res.data.whatsappUrl) {
            this.whatsappUrl = res.data.whatsappUrl;
          }
        }
      }
    });

    this.supportService.getWhatsAppConfig().subscribe({
      next: res => {
        if (res?.success && res.data?.whatsappUrl) {
          this.whatsappUrl = res.data.whatsappUrl;
        }
      }
    });

    if (this.isLoggedIn) {
      this.fetchMyTickets();
    }
  }

  fetchMyTickets(): void {
    if (!this.isLoggedIn) {
      this.myTickets = [];
      return;
    }
    this.isLoadingMyTickets = true;
    this.myTicketsError = '';
    this.supportService.getMyTickets().subscribe({
      next: res => {
        this.isLoadingMyTickets = false;
        if (res?.success && Array.isArray(res.data)) {
          this.myTickets = res.data;
        } else {
          this.myTickets = [];
        }
      },
      error: err => {
        this.isLoadingMyTickets = false;
        this.myTicketsError = err.error?.message || 'Unable to load your support tickets right now.';
      }
    });
  }

  openMyTicket(ticket: SupportTicket): void {
    this.searchTicketNumber = ticket.ticketNumber;
    this.searchAccessSecret = '';
    this.trackTicket();
  }

  getTicketStatusLabel(status: string): string {
    switch (String(status || '').toUpperCase()) {
      case 'OPEN': return 'Open';
      case 'IN_PROGRESS': return 'In Progress';
      case 'WAITING_FOR_CUSTOMER': return 'Waiting for You';
      case 'RESOLVED': return 'Resolved';
      case 'CLOSED': return 'Closed';
      default: return status || 'Unknown';
    }
  }

  isStaffMessage(senderType: string | undefined): boolean {
    const t = String(senderType || '').toUpperCase();
    return t === 'STAFF' || t === 'ADMIN';
  }

  get faqCategories(): string[] {
    const cats = Array.from(new Set(this.faqs.map(f => f.category).filter((c): c is string => !!c)));
    return ['ALL', ...cats];
  }

  get filteredFaqs(): FaqItem[] {
    return this.faqs.filter(faq => {
      const matchesCategory = this.selectedFaqCategory === 'ALL' ||
        faq.category?.toLowerCase() === this.selectedFaqCategory.toLowerCase();
      const query = this.faqSearchQuery.trim().toLowerCase();
      const matchesSearch = !query ||
        faq.question?.toLowerCase().includes(query) ||
        faq.answer?.toLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }

  selectCategory(cat: string): void {
    this.selectedFaqCategory = cat;
    this.openFaqIndex = 0;
  }

  clearFaqSearch(): void {
    this.faqSearchQuery = '';
    this.openFaqIndex = 0;
  }

  toggleFaq(index: number): void {
    this.openFaqIndex = this.openFaqIndex === index ? null : index;
  }

  getWhatsappHref(): string | null {
    const raw = (this.storeInfo?.whatsapp || '').trim();
    if (!raw) return null;
    const digits = raw.replace(/[^0-9]/g, '');
    return digits ? `https://wa.me/${digits}` : null;
  }

  submitInquiry(): void {
    const name = this.inquiryForm.name.trim();
    const email = this.inquiryForm.email.trim();
    const phone = this.inquiryForm.phone.trim();
    const subject = this.inquiryForm.subject.trim();
    const message = this.inquiryForm.message.trim();

    if (!name || !email || !phone || !subject || !message) {
      this.errorMessage = 'Please complete all required fields (Name, Email, Phone, Subject, Message).';
      return;
    }
    if (phone.length < 6) {
      this.errorMessage = 'Please enter a valid phone number (at least 6 characters).';
      return;
    }
    if (subject.length < 2 || message.length < 3) {
      this.errorMessage = 'Please enter a valid subject and message.';
      return;
    }

    this.isSubmitting = true;
    this.errorMessage = '';
    this.successMessage = '';

    this.supportService.submitInquiry(this.inquiryForm).subscribe({
      next: res => {
        this.isSubmitting = false;
        if (res?.success && res.data) {
          this.submittedTicket = res.data;
          if (res.data.guestAccessSecret) {
            this.successMessage = `Inquiry received! Your ticket reference is #${res.data.ticketNumber}.\nYour private Guest Access Key is: ${res.data.guestAccessSecret}\nPlease save this key. You will need both your ticket number and this key to view replies.`;
            this.searchTicketNumber = res.data.ticketNumber;
            this.searchAccessSecret = res.data.guestAccessSecret;
          } else {
            this.successMessage = `Inquiry received! Your ticket number is #${res.data.ticketNumber}. Our team will get back to you shortly.`;
          }
          if (this.isLoggedIn) {
            this.fetchMyTickets();
          }
          this.inquiryForm = {
            name: '',
            email: '',
            phone: '',
            orderNumber: '',
            subject: '',
            message: '',
            priority: 'MEDIUM'
          };
        }
      },
      error: err => {
        this.isSubmitting = false;
        this.errorMessage = err.error?.message || 'Failed to submit inquiry. Please call our store directly.';
      }
    });
  }

  trackTicket(): void {
    const tkt = this.searchTicketNumber.trim().toUpperCase();
    if (!tkt) {
      this.ticketSearchError = 'Please enter a ticket number';
      return;
    }

    this.isTrackingTicket = true;
    this.ticketSearchError = '';
    this.trackedTicket = null;

    const secret = this.searchAccessSecret ? this.searchAccessSecret.trim() : undefined;
    this.supportService.getTicket(tkt, secret).subscribe({
      next: res => {
        this.isTrackingTicket = false;
        if (res?.success && res.data) {
          this.trackedTicket = res.data;
        }
      },
      error: err => {
        this.isTrackingTicket = false;
        this.ticketSearchError = err.error?.message || 'Support ticket not found or access denied. Please verify your ticket number and guest access key.';
      }
    });
  }

  sendTicketReply(): void {
    if (!this.trackedTicket || !this.replyMessageText.trim()) return;

    this.isSendingReply = true;
    const secret = this.searchAccessSecret ? this.searchAccessSecret.trim() : undefined;
    this.supportService.replyTicket(this.trackedTicket.ticketNumber, this.replyMessageText.trim(), undefined, secret).subscribe({
      next: res => {
        this.isSendingReply = false;
        this.replyMessageText = '';
        if (res?.success && res.data) {
          this.trackedTicket = res.data;
        }
      },
      error: err => {
        this.isSendingReply = false;
        this.ticketSearchError = err.error?.message || 'Failed to send reply. Please verify your access key.';
      }
    });
  }
}
