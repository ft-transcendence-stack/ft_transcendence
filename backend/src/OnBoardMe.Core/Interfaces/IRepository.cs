using System.Linq.Expressions;
using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Generic repository interface defining standard CRUD operations.
/// </summary>
/// <typeparam name="T">Entity type inheriting from BaseEntity</typeparam>
public interface IRepository<T> where T : BaseEntity
{
    Task<T?> GetByIdAsync(int id, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<T>> GetAllAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<T>> FindAsync(Expression<Func<T, bool>> predicate, CancellationToken cancellationToken = default);
    Task<T> AddAsync(T entity, CancellationToken cancellationToken = default);
    void Update(T entity);
    void Delete(T entity);
}

