import React from "react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Đã xảy ra lỗi không mong muốn.",
    };
  }

  componentDidCatch(error: Error) {
    console.error("App ErrorBoundary caught:", error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyText =
      "Ứng dụng gặp trục trặc khi đồng bộ dữ liệu tài khoản. Vui lòng tải lại trang.";
    if (this.state.message.includes("Missing or insufficient permissions")) {
      friendlyText =
        "Tài khoản của bạn chưa có quyền truy cập mục này hoặc phiên đăng nhập cần được làm mới.";
    }

    return (
      <div className="min-h-screen bg-[#FBF9F5] text-[#1C1917] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[#D8D1C5] bg-[#F3EFE7] p-6 space-y-4">
          <h1 className="font-serif text-xl font-semibold text-[#1C1917]">
            Thanh Văn gặp gián đoạn tạm thời
          </h1>
          <p className="text-sm text-[#57534E] leading-relaxed">{friendlyText}</p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 text-sm font-medium text-white hover:bg-[#172E6E]"
            >
              Tải lại trang
            </button>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: "" })}
              className="rounded-lg border border-[#D8D1C5] bg-[#FBF9F5] px-4 py-2 text-sm font-medium text-[#1C1917] hover:border-[#1E3A8A]"
            >
              Thử tiếp tục
            </button>
          </div>
        </div>
      </div>
    );
  }
}
